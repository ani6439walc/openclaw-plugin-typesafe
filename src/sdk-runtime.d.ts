// Only the SDK exports used here whose public declarations are absent in OpenClaw 2026.12.10.
declare module "openclaw/plugin-sdk/model-ref-parse" {
  export function findNormalizedProviderValue<T>(
    entries: Record<string, T> | undefined,
    provider: string,
  ): T | undefined;
}

declare module "openclaw/plugin-sdk/provider-http" {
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
}
