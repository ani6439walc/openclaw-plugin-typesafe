import { hasCredentials, type RuntimeConfig } from "./config.js";
import { EvaluationError, evaluationError } from "./errors.js";
import { localInput, parseLocalResult } from "./local.js";
import { parseInput, parseResult } from "./schema.js";
import { requestEvaluation } from "./transport.js";

function containsSecret(value: unknown, secret: string): boolean {
  if (typeof value === "string") {
    return value.includes(secret);
  }
  if (!value || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsSecret(item, secret));
  }
  for (const [key, item] of Object.entries(value)) {
    if (key.includes(secret) || containsSecret(item, secret)) {
      return true;
    }
  }
  return false;
}

/** Evaluate explicit state without ambient credentials, retries, or vendor diagnostics. */
export async function evaluate(
  input: unknown,
  config: RuntimeConfig,
  signal?: AbortSignal,
  deadlineMonotonicMs?: number,
  isAdmissible?: () => boolean,
) {
  if (signal?.aborted) {
    throw evaluationError(undefined, true);
  }
  // Hosted path validates the serialized 4 MiB limit once in transport.ts; local Kev transforms
  // criteria before dispatch, so enforce the original input byte limit before localInput().
  const parsed = parseInput(input, { skipByteCheck: !config.baseUrl });
  const model = parsed.model;
  if (!model) {
    throw new EvaluationError("TypeSafe requires a host-selected model.", "unsupported-input");
  }
  if (model === "kev-latest" && !config.baseUrl) {
    throw new EvaluationError(
      "Kev requires a local System One server. Configure baseUrl in TypeSafe plugin Settings.",
      "unsupported-input",
    );
  }
  if (!hasCredentials(config)) {
    throw new Error("TypeSafe API key is missing. Configure a SecretRef in plugin Settings.");
  }
  try {
    const wireInput = config.baseUrl ? localInput(parsed) : parsed;
    const response = await requestEvaluation({
      body: { ...wireInput, model },
      apiKey: config.baseUrl ? undefined : config.apiKey,
      baseUrl: config.baseUrl,
      apiBaseUrl: config.apiBaseUrl,
      timeoutMs: config.timeoutMs,
      signal,
      deadlineMonotonicMs,
      isAdmissible,
    });
    signal?.throwIfAborted();
    const evaluation = config.baseUrl
      ? parseLocalResult(response, wireInput, parsed, { skipByteCheck: true })
      : parseResult(response, parsed, { skipByteCheck: true });
    if (!config.baseUrl && config.apiKey && containsSecret(evaluation, config.apiKey)) {
      throw new EvaluationError(
        "TypeSafe evaluation failed or returned an invalid response.",
        "invalid-response",
      );
    }
    return { evaluation };
  } catch (error) {
    throw evaluationError(error, signal?.aborted ?? false);
  }
}
