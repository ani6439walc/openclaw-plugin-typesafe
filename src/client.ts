import { isDeepStrictEqual } from "node:util";
import { getModelProviderRequestTransport } from "openclaw/plugin-sdk/agent-harness-runtime";
import {
  encodeSystemOneQuestions,
  type DecisionProviderContextV2,
  type ProviderDecisionOutcomeV2,
} from "openclaw/plugin-sdk/decisions";
import {
  evaluateDecisionHttp,
  type DecisionHttpRoute,
} from "openclaw/plugin-sdk/decisions-http-runtime";
import { findNormalizedProviderValue } from "openclaw/plugin-sdk/model-ref-parse";
import {
  createProviderCredentialMatcher,
  readProviderJsonResponse,
  resolveProviderHttpRequestConfigWithOriginTrust,
} from "openclaw/plugin-sdk/provider-http";
import { parseRetryAfterHeaderSeconds } from "openclaw/plugin-sdk/retry-runtime";
import {
  getRuntimeConfigSnapshot,
  getRuntimeConfigSourceSnapshot,
  selectApplicableRuntimeConfig,
} from "openclaw/plugin-sdk/runtime-config-snapshot";
import { coerceSecretRef } from "openclaw/plugin-sdk/secret-input";
import { fetchWithSsrFGuard } from "openclaw/plugin-sdk/ssrf-runtime";
import { isRecord } from "openclaw/plugin-sdk/string-coerce-runtime";
import {
  HOSTED_ORIGIN,
  isSystemOneLoopback,
  providerBaseUrl,
  usesHostedEndpoint,
  type RuntimeConfig,
} from "./config.js";
import {
  decodeTypeSafeDecisionResult,
  encodeTypeSafeLocalInput,
  restoreTypeSafeLocalLegends,
  type TypeSafeDecisionBatch,
} from "./decision-codec.js";
import {
  MAX_IMAGE_REQUEST_BYTES,
  MAX_JSON_BYTES,
  parseInput,
  parseResult,
  type EvaluationInput,
  type ImageAssets,
} from "./schema.js";

const IMAGE_OPT_IN_HEADER = "TypeSafe-Danger-Zone-Images";
const API_BASE_URL = `${HOSTED_ORIGIN}/v1`;
const ANONYMOUS_HTTP_HEADERS = new Set([
  "accept",
  "accept-language",
  "content-type",
  "user-agent",
  "x-request-id",
  "x-correlation-id",
  "traceparent",
  "tracestate",
]);
const unsupported = { status: "unavailable", reason: "unsupported-input" } as const;
const transportUnavailable = { status: "unavailable", reason: "transport" } as const;
const invalidResponse = { status: "unavailable", reason: "invalid-response" } as const;

async function hasLiteralPreparedHeaders(
  context: DecisionProviderContextV2,
  headers: Headers,
): Promise<boolean> {
  // Accept and Content-Type supplied by this client need no configured provenance.
  const configuredNames = Object.keys(context.model.headers ?? {}).filter((name) =>
    headers.has(name),
  );
  if (configuredNames.length === 0) {
    return true;
  }
  const active = getRuntimeConfigSnapshot();
  const source = getRuntimeConfigSourceSnapshot();
  if (!active || !source) {
    return false;
  }
  const provider = (config: DecisionProviderContextV2["config"]) =>
    findNormalizedProviderValue(config.models?.providers, "typesafe");
  if (!isDeepStrictEqual(provider(context.config), provider(active))) {
    return false;
  }
  try {
    // The published source has already undergone env substitution. Read the authored
    // values without applying file changes, then bind them to the published source.
    const { readConfigFileSnapshot } = await import("openclaw/plugin-sdk/health");
    const { valid, authoredConfig, sourceConfig } = await readConfigFileSnapshot({
      observe: false,
      isolateEnv: true,
      recoverSuspicious: false,
    });
    if (
      !valid ||
      !authoredConfig ||
      getRuntimeConfigSnapshot() !== active ||
      getRuntimeConfigSourceSnapshot() !== source ||
      selectApplicableRuntimeConfig({
        inputConfig: sourceConfig,
        runtimeConfig: active,
        runtimeSourceConfig: source,
      }) !== active
    ) {
      return false;
    }
    const authored = provider(authoredConfig);
    const modelId = context.model.id;
    const models = authored?.models?.filter(({ id }) =>
      [modelId, `typesafe/${modelId}`].includes(id.trim()),
    );
    if (models && models.length > 1) {
      return false;
    }
    const literals = new Map<string, unknown>();
    for (const layer of [authored?.headers, models?.[0]?.headers, authored?.request?.headers]) {
      const names = new Set<string>();
      for (const [name, value] of Object.entries(layer ?? {})) {
        const normalized = name.trim().toLowerCase();
        if (names.has(normalized)) {
          return false;
        }
        names.add(normalized);
        literals.set(normalized, value);
      }
    }
    return configuredNames.every((name) => {
      const value = literals.get(name.toLowerCase());
      return (
        typeof value === "string" &&
        !value.includes("${") &&
        !coerceSecretRef(value) &&
        value.trim() === headers.get(name)
      );
    });
  } catch {
    context.signal.throwIfAborted();
    return false;
  }
}

/** The shared executor cannot accept a loopback-only DNS lookup in OpenClaw 2026.12.10. */
async function evaluateDirectLoopback(
  context: DecisionProviderContextV2,
  route: DecisionHttpRoute<ProviderDecisionOutcomeV2>,
  url: URL,
  headers: Headers,
): Promise<ProviderDecisionOutcomeV2> {
  const { auth, signal } = context;
  signal.throwIfAborted();
  if (auth.mode !== "api-key" || !auth.apiKey) {
    return { status: "unavailable", reason: "credentials-unavailable" };
  }
  const timeoutMs = context.deadlineMonotonicMs - performance.now();
  if (timeoutMs <= 0 || !context.isAdmissible()) {
    return transportUnavailable;
  }
  try {
    const requireDirectTransport = () => {
      // In OpenClaw 2026.12.10, managed proxy can take precedence over direct dispatch.
      if (process.env.OPENCLAW_PROXY_ACTIVE === "1") {
        throw new Error("Direct TypeSafe loopback requests require unmanaged transport.");
      }
    };
    requireDirectTransport();
    const guarded = await fetchWithSsrFGuard({
      url: `${route.baseUrl}/${route.endpointPath}`,
      signal,
      timeoutMs,
      maxRedirects: 0,
      beforeRequest: requireDirectTransport,
      capture: false,
      outboundHttpFamily: "provider",
      auditContext: "typesafe-decisions",
      policy: { allowedOrigins: [url.origin] },
      dispatcherPolicy: { mode: "direct" },
      ...(url.hostname === "localhost" && {
        lookupFn: async () => [
          { address: "127.0.0.1", family: 4 },
          { address: "::1", family: 6 },
        ],
      }),
      init: { method: "POST", headers, body: route.body },
    });
    try {
      const { response } = guarded;
      switch (response.status) {
        case 401:
        case 403:
          return { status: "unavailable", reason: "authentication" };
        case 429: {
          const milliseconds = response.headers.get("retry-after-ms")?.trim();
          const delayMs = milliseconds ? Number(milliseconds) : NaN;
          const retryAfterMs =
            Number.isFinite(delayMs) && delayMs >= 0
              ? delayMs
              : (parseRetryAfterHeaderSeconds(response.headers.get("retry-after")) ?? NaN) * 1000;
          return {
            status: "unavailable",
            reason: "rate-limited",
            ...(Number.isFinite(retryAfterMs) && retryAfterMs >= 0 ? { retryAfterMs } : {}),
          };
        }
        case 400:
        case 413:
        case 422:
          return unsupported;
      }
      if (!response.ok) {
        return transportUnavailable;
      }
      try {
        const payload = await readProviderJsonResponse<unknown>(response, "Decision request", {
          maxBytes: MAX_JSON_BYTES,
          signal: guarded.signal,
          requestHeaders: headers,
        });
        const serialized = JSON.stringify(payload);
        const matchesCredential = createProviderCredentialMatcher({
          headers,
          request: getModelProviderRequestTransport(context.model),
          configuredHeaderNames: Object.keys(context.model.headers ?? {}),
          defaultAuthHeader: "Authorization",
          defaultAuthPrefix: "Bearer ",
        });
        return serialized.includes(auth.apiKey) || matchesCredential(serialized)
          ? invalidResponse
          : route.decode(payload);
      } catch {
        guarded.signal?.throwIfAborted();
        return invalidResponse;
      }
    } finally {
      await guarded.release();
    }
  } catch {
    signal.throwIfAborted();
    return transportUnavailable;
  }
}

/** Evaluate explicit state without ambient credentials, retries, or vendor diagnostics. */
export async function evaluateTypeSafeDecision(
  batch: TypeSafeDecisionBatch,
  assets: ImageAssets | undefined,
  context: DecisionProviderContextV2,
  config: RuntimeConfig,
): Promise<ProviderDecisionOutcomeV2> {
  const model = context.model.id;
  const hosted = usesHostedEndpoint(config);
  // Kev requires a local System One server.
  if (model === "kev-latest" && hosted) {
    return unsupported;
  }
  let parsed: EvaluationInput;
  let baseUrl: string;
  try {
    parsed = parseInput({
      state: batch.state.type === "text" ? batch.state.text : batch.state.value,
      questions: encodeSystemOneQuestions(batch),
      model,
    });
    baseUrl = config.providerConfig
      ? providerBaseUrl(context.model.baseUrl ?? config.providerConfig.baseUrl)
      : config.baseUrl
        ? `${config.baseUrl}/v1`
        : API_BASE_URL;
  } catch {
    return unsupported;
  }
  const local = !assets && !hosted;
  const wireInput = local ? encodeTypeSafeLocalInput(parsed) : parsed;
  const body = JSON.stringify({ ...wireInput, model, ...(assets ? { assets } : {}) });
  if (
    (assets && baseUrl !== API_BASE_URL) ||
    Buffer.byteLength(body) > (assets ? MAX_IMAGE_REQUEST_BYTES : MAX_JSON_BYTES)
  ) {
    return unsupported;
  }
  // Legacy loopback config never uses the hosted plugin key.
  const sendsCredential =
    (!config.baseUrl || Boolean(config.providerConfig)) &&
    config.providerConfig?.authHeader !== false;
  const authHeaders = (apiKey: string): Record<string, string> =>
    sendsCredential && apiKey !== "typesafe-local" ? { Authorization: `Bearer ${apiKey}` } : {};
  const boundedContext = {
    ...context,
    deadlineMonotonicMs: Math.min(
      context.deadlineMonotonicMs,
      performance.now() + config.timeoutMs,
    ),
  };
  const route: DecisionHttpRoute<ProviderDecisionOutcomeV2> = {
    provider: "typesafe",
    baseUrl,
    endpointPath: "systemone",
    body,
    // The opt-in describes this request body, not a persistent provider setting.
    requestHeaders: { [IMAGE_OPT_IN_HEADER]: assets ? "true" : null },
    // The synthetic local marker is no-auth evidence, never a bearer credential.
    authHeaders,
    maxResponseBytes: MAX_JSON_BYTES,
    decode: (payload) => {
      let value = payload;
      if (local) {
        if (!isRecord(value)) {
          throw new Error("Invalid local System One response.");
        }
        if ("latency_ms" in value) {
          const { latency_ms, ...rest } = value;
          if (typeof latency_ms !== "number" || !Number.isFinite(latency_ms) || latency_ms < 0) {
            throw new Error("Invalid local System One latency metadata.");
          }
          value = rest;
        }
      }
      const evaluation = parseResult(value, wireInput);
      if (local) {
        restoreTypeSafeLocalLegends(evaluation, parsed);
      }
      const result = decodeTypeSafeDecisionResult(batch, evaluation);
      return result ? { status: "ok", result } : invalidResponse;
    },
  };

  const url = new URL(baseUrl);
  const legacyKev = Boolean(config.baseUrl && !config.providerConfig);
  const loopback = isSystemOneLoopback(url);
  if (legacyKev && !loopback) {
    return transportUnavailable;
  }
  if (!legacyKev && url.protocol === "https:") {
    return evaluateDecisionHttp(boundedContext, route);
  }

  const request = getModelProviderRequestTransport(context.model);
  const authOverride = request?.auth;
  const useDefaultAuth = !authOverride || authOverride.mode === "provider-default";
  let headers: Headers;
  try {
    // Mirror the SDK's merge. The prepared model already includes any override header.
    headers = resolveProviderHttpRequestConfigWithOriginTrust({
      baseUrl,
      defaultBaseUrl: baseUrl,
      provider: route.provider,
      capability: "other",
      transport: "http",
      defaultHeaders: {
        ...(useDefaultAuth && context.auth.apiKey ? authHeaders(context.auth.apiKey) : {}),
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      headers: context.model.headers,
    }).headers;
    headers.delete(IMAGE_OPT_IN_HEADER);
  } catch {
    return transportUnavailable;
  }
  // Unknown header names can carry credentials. Exempt only recognized metadata.
  const carriesCredential =
    !useDefaultAuth ||
    [...headers].some(
      ([name, value]) =>
        !ANONYMOUS_HTTP_HEADERS.has(name) &&
        !(name === "typesafe-danger-zone-long-context" && /^(true|false)$/.test(value)),
    );
  if (legacyKev || (loopback && carriesCredential)) {
    if (request?.proxy || request?.allowPrivateNetwork === false) {
      return transportUnavailable;
    }
    return evaluateDirectLoopback(boundedContext, route, url, headers);
  }
  if (carriesCredential) {
    return transportUnavailable;
  }
  if (!loopback && !(await hasLiteralPreparedHeaders(context, headers))) {
    return transportUnavailable;
  }

  return evaluateDecisionHttp(boundedContext, route);
}
