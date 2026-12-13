// Only the SDK exports used here whose public declarations are absent in OpenClaw 2026.12.10.
declare module "openclaw/plugin-sdk/model-ref-parse" {
  export function findNormalizedProviderValue<T>(
    entries: Record<string, T> | undefined,
    provider: string,
  ): T | undefined;
}

declare module "openclaw/plugin-sdk/provider-http" {
  import type { DecisionHttpExecution } from "openclaw/plugin-sdk/decisions-http-runtime";
  import type { OpenClawConfig } from "openclaw/plugin-sdk/plugin-entry";
  import type { ModelRequestHeaders } from "openclaw/plugin-sdk/provider-request-headers";

  type Provider = NonNullable<NonNullable<OpenClawConfig["models"]>["providers"]>[string];

  export function resolveProviderRequestHeaders(params: {
    provider: string;
    baseUrl?: string;
    callerHeaders?: ModelRequestHeaders;
    defaultHeaders?: ModelRequestHeaders;
    precedence?: "caller-wins" | "defaults-win";
    request?: Provider["request"];
  }): ModelRequestHeaders | undefined;

  export function resolveProviderHttpRequestConfigWithOriginTrust(params: {
    baseUrl: string;
    defaultBaseUrl: string;
    provider: string;
    capability: "other";
    transport: "http";
    defaultHeaders: ModelRequestHeaders;
    headers?: ModelRequestHeaders;
  }): { headers: Headers };

  export function readProviderJsonResponse<T>(
    response: Response,
    label: string,
    options: { maxBytes: number; signal?: AbortSignal; requestHeaders: Headers },
  ): Promise<T>;

  export function createProviderCredentialMatcher(params: {
    headers: Headers;
    request?: DecisionHttpExecution<unknown>["request"];
    configuredHeaderNames?: string[];
    defaultAuthHeader: string;
    defaultAuthPrefix: string;
  }): (text: string) => boolean;
}

declare module "openclaw/plugin-sdk/retry-runtime" {
  export function parseRetryAfterHeaderSeconds(value: string | null): number | undefined;
}
