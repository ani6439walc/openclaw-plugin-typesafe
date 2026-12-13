import dns from "node:dns/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { attachModelProviderRequestTransport } from "openclaw/plugin-sdk/agent-harness-runtime";
import type { DecisionProviderContextV2 } from "openclaw/plugin-sdk/decisions";
import type { OpenClawConfig } from "openclaw/plugin-sdk/plugin-entry";
import { getPreparedPluginSecretInput } from "openclaw/plugin-sdk/secret-input-runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runtimeConfig } from "./config.js";
import {
  mixedFixture,
  mockJsonResponse,
  registeredPreparedDecisionProvider,
} from "./transport.test-support.js";

// mock-isolation: the hosted plugin key comes from a fixture, not host secret state.
vi.mock("openclaw/plugin-sdk/secret-input-runtime", () => ({
  getPreparedPluginSecretInput: vi.fn(),
}));

const { batch, input, response, result } = mixedFixture;
const localUrl = "http://127.0.0.1:8009";
const kev = (value: object) => ({ ...value, model: "kev-latest" });

function registered(config: OpenClawConfig) {
  return registeredPreparedDecisionProvider(() => config);
}
const plugin = (config: Record<string, unknown> = {}) =>
  registered({ plugins: { entries: { typesafe: { config } } } });
const context = (model = input.model, apiKey = "synthetic-key"): DecisionProviderContextV2 => ({
  model: { provider: "typesafe", id: model, name: model },
  config: {},
  auth: { mode: "api-key", apiKey },
  signal: new AbortController().signal,
  deadlineMonotonicMs: performance.now() + 2000,
  isAdmissible: () => true,
});
function sent(fetch: ReturnType<typeof mockJsonResponse>) {
  const [url, init] = fetch.mock.calls[0]!;
  if (typeof init?.body !== "string") {
    throw new Error("Expected a serialized TypeSafe request");
  }
  return { url, headers: new Headers(init.headers), body: JSON.parse(init.body) };
}

beforeEach(() => {
  vi.mocked(getPreparedPluginSecretInput).mockReturnValue({ revision: 1, value: "synthetic-key" });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("sends hosted Jev evaluations with the prepared bearer", async () => {
  const fetch = mockJsonResponse({
    ...response,
    metrics: { latency: 3 },
    usage: { ...response.usage, cached_tokens: 4 },
  });
  await expect(plugin().evaluate(batch, context())).resolves.toEqual(result);
  const { url, headers, body } = sent(fetch);
  expect(url).toBe("https://api.typesafe.ai/v1/systemone");
  expect(headers.get("authorization")).toBe("Bearer synthetic-key");
  expect(body).toEqual(input);
});

it("accepts Bifrost Gemini Decision 1 Noul confidence through the V2 provider", async () => {
  const model = "gemini-decision-1";
  const baseUrl = "https://decision.example.com/typesafe/v1";
  const fetch = mockJsonResponse({
    model,
    answers: { q: { type: "noul", noul: 0.37, confidence: 0.81 } },
    usage: response.usage,
  });
  const provider = registered({
    models: { providers: { typesafe: { baseUrl, apiKey: "synthetic-key", models: [] } } },
  });
  await expect(
    provider.evaluate({ state: batch.state, questions: { q: batch.questions.q } }, context(model)),
  ).resolves.toEqual({
    status: "ok",
    result: {
      model,
      answers: { q: { type: "boolean", probabilityTrue: 0.37 } },
      usage: result.result.usage,
    },
  });
  const { url, headers, body } = sent(fetch);
  expect(url).toBe(`${baseUrl}/systemone`);
  expect(headers.get("authorization")).toBe("Bearer synthetic-key");
  expect(body).toEqual({ model, state: input.state, questions: { q: input.questions.q } });
});

it("encodes local Kev requests, strips latency and never sends a hosted key", async () => {
  const fetch = mockJsonResponse(kev(mixedFixture.localResponse));
  await expect(
    plugin({ baseUrl: localUrl }).evaluate(batch, context("kev-latest", "hosted-secret")),
  ).resolves.toEqual({ ...result, result: kev(result.result) });
  const { url, headers, body } = sent(fetch);
  expect(url).toBe(`${localUrl}/v1/systemone`);
  expect(headers.has("authorization")).toBe(false);
  expect(body).toEqual(kev(mixedFixture.localInput));
});

it("pins legacy Kev to direct localhost and honors a custom provider's explicit proxy", async () => {
  const reachedKev = vi.fn();
  const reachedProxy = vi.fn();
  const server = createServer((request, reply) => {
    reachedKev(request.url);
    request.resume();
    reply.setHeader("Content-Type", "application/json");
    reply.end(JSON.stringify(kev(mixedFixture.localResponse)));
  });
  const proxy = createServer((_request, reply) => {
    reachedProxy();
    reply.writeHead(502).end();
  }).on("connect", (_request, socket) => {
    reachedProxy();
    socket.destroy();
  });
  try {
    server.listen(0, "127.0.0.1");
    proxy.listen(0, "127.0.0.1");
    await Promise.all([once(server, "listening"), once(proxy, "listening")]);
    const port = (address: ReturnType<typeof server.address>) => {
      if (!address || typeof address === "string") {
        throw new Error("Expected an ephemeral loopback TCP port");
      }
      return address.port;
    };
    const proxyUrl = `http://127.0.0.1:${port(proxy.address())}`;
    const proxyEnvNames = ["http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY"];
    for (const name of proxyEnvNames) {
      vi.stubEnv(name, proxyUrl);
    }
    vi.stubEnv("no_proxy", "");
    vi.stubEnv("NO_PROXY", "");
    const lookup = vi.spyOn(dns, "lookup");
    const baseUrl = `http://localhost:${port(server.address())}`;
    await expect(
      plugin({ baseUrl }).evaluate(batch, context("kev-latest", "typesafe-local")),
    ).resolves.toEqual({ ...result, result: kev(result.result) });
    expect(reachedKev).toHaveBeenCalledExactlyOnceWith("/v1/systemone");
    expect(reachedProxy).not.toHaveBeenCalled();
    expect(lookup.mock.calls.some(([hostname]) => hostname === "localhost")).toBe(false);

    for (const name of proxyEnvNames) {
      vi.stubEnv(name, "");
    }
    const request = {
      allowPrivateNetwork: true,
      proxy: { mode: "explicit-proxy", url: proxyUrl },
    } as const;
    const provider = registered({
      models: {
        providers: {
          typesafe: { baseUrl: `https://127.0.0.1:${port(server.address())}`, request, models: [] },
        },
      },
    });
    const prepared = context(input.model, "typesafe-local");
    const model = attachModelProviderRequestTransport(prepared.model, request);
    await expect(provider.evaluate(batch, { ...prepared, model })).resolves.toEqual({
      status: "unavailable",
      reason: "transport",
    });
    expect(reachedProxy).toHaveBeenCalledOnce();
    expect(reachedKev).toHaveBeenCalledOnce();
  } finally {
    await Promise.all(
      [server, proxy].map(
        (listener) =>
          new Promise<void>((resolve) => {
            listener.close(() => resolve());
          }),
      ),
    );
  }
});

it.each([-1, "15"])("rejects invalid local latency metadata %s", async (latency_ms) => {
  mockJsonResponse(kev({ ...mixedFixture.localResponse, latency_ms }));
  await expect(
    plugin({ baseUrl: localUrl }).evaluate(batch, context("kev-latest", "typesafe-local")),
  ).resolves.toEqual({ status: "unavailable", reason: "invalid-response" });
});

it("refuses hosted dispatch for local Kev", async () => {
  const fetch = mockJsonResponse(response);
  await expect(plugin().evaluate(batch, context("kev-latest"))).resolves.toEqual({
    status: "unavailable",
    reason: "unsupported-input",
  });
  expect(fetch).not.toHaveBeenCalled();
});

it("allows unauthenticated HTTP when the configured provider disables its auth header", async () => {
  const fetch = mockJsonResponse({ ...mixedFixture.localResponse, model: input.model });
  const provider = registered({
    models: {
      providers: {
        typesafe: {
          baseUrl: "http://decision.example.com/v1",
          apiKey: "synthetic-key",
          authHeader: false,
          models: [],
        },
      },
    },
  });
  await expect(provider.evaluate(batch, context())).resolves.toEqual(result);
  const { url, headers } = sent(fetch);
  expect(url).toBe("http://decision.example.com/v1/systemone");
  expect(headers.has("authorization")).toBe(false);
});

it("rejects the configured provider bearer if the prepared URL is non-loopback HTTP", async () => {
  const fetch = mockJsonResponse(mixedFixture.localResponse);
  const provider = registered({
    models: {
      providers: {
        typesafe: {
          baseUrl: "https://decision.example.com/v1",
          apiKey: "synthetic-key",
          models: [],
        },
      },
    },
  });
  const { model, ...prepared } = context();
  const auth = provider.provider.resolveSyntheticAuth?.({ provider: "typesafe" });
  expect(auth).toMatchObject({ apiKey: "synthetic-key", mode: "api-key" });
  await expect(
    provider.evaluate(batch, {
      ...prepared,
      auth: { ...prepared.auth, apiKey: auth?.apiKey },
      model: { ...model, baseUrl: "http://decision.example.com/v1" },
    }),
  ).resolves.toEqual({ status: "unavailable", reason: "transport" });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  {
    headers: { Authorization: "Bearer synthetic-override" },
    auth: { mode: "authorization-bearer", token: "synthetic-override" } as const,
  },
  {
    headers: { "X-Decision-Token": "synthetic-override" },
    auth: { mode: "header", headerName: "X-Decision-Token", value: "synthetic-override" } as const,
  },
  { headers: { aUtHoRiZaTiOn: "Basic c3ludGhldGlj" } },
])(
  "rejects prepared HTTP auth headers and overrides before dispatch %#",
  async ({ headers, auth }) => {
    const fetch = mockJsonResponse(mixedFixture.localResponse);
    const provider = registered({
      models: {
        providers: {
          typesafe: { baseUrl: "http://decision.example.com", authHeader: false, models: [] },
        },
      },
    });
    const prepared = context(input.model, "typesafe-local");
    const model = attachModelProviderRequestTransport({ ...prepared.model, headers }, { auth });
    await expect(provider.evaluate(batch, { ...prepared, model })).resolves.toEqual({
      status: "unavailable",
      reason: "transport",
    });
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each(["127.0.0.1", "[::1]", "localhost"])(
  "allows a configured provider bearer on HTTP loopback %s",
  async (host) => {
    const fetch = mockJsonResponse(mixedFixture.localResponse);
    const baseUrl = `http://${host}:8009`;
    const provider = registered({
      models: { providers: { typesafe: { baseUrl, apiKey: "synthetic-key", models: [] } } },
    });
    await expect(provider.evaluate(batch, context())).resolves.toEqual(result);
    expect(sent(fetch).url).toBe(`${baseUrl}/v1/systemone`);
    expect(sent(fetch).headers.get("authorization")).toBe("Bearer synthetic-key");
  },
);

it.each([
  { answers: { c: response.answers.c, s: response.answers.s } },
  { answers: { ...response.answers, q: { type: "noul", noul: 1.01 } } },
  { usage: { input_tokens: "12", output_tokens: 3 } },
  { metrics: Array.from({ length: 65 }).reduce<unknown>((value) => [value], null) },
])("rejects an invalid native response %#", async (invalid) => {
  mockJsonResponse({ ...response, ...invalid });
  await expect(plugin().evaluate(batch, context())).resolves.toEqual({
    status: "unavailable",
    reason: "invalid-response",
  });
});

it.each(["http://127.0.0.1:8009/", "https://localhost"])(
  "accepts an explicit loopback origin %s",
  (url) => {
    expect(runtimeConfig({ baseUrl: url, apiKey: "ignored-secret" })).toEqual({
      baseUrl: new URL(url).origin,
      timeoutMs: 30000,
    });
  },
);

it.each([
  "https://remote.example",
  "http://localhost.example",
  "http://localhost:8009/v1",
  "http://localhost:8009?x=1",
  "http://localhost:8009#x",
  "file:///localhost",
  "http://localhost:65536",
  "http://127.1:8009",
  "http://2130706433:8009",
  "http://localhost.:8009",
  null,
])("rejects unsafe loopback endpoint %s", (url) => {
  expect(() => runtimeConfig({ baseUrl: url })).toThrow("baseUrl");
});
