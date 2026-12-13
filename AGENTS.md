# TypeSafe contributor guide

TypeSafe registers a provider for OpenClaw's shared decision-model API. See the
[README](README.md) for choosing a model and setting up a System One endpoint.

## Source and runtime boundaries

- `src/index.ts` registers the provider. `src/decisions.ts` adapts host
  evaluations, `src/schema.ts` validates inputs and answers, and `src/errors.ts`
  maps failures to host outcomes.
- `src/config.ts` and `src/credentials.ts` read only
  `plugins.entries.typesafe.config` for provider settings. Keep `baseUrl`,
  `apiKey`, and `timeoutMs` aligned with the [manifest](openclaw.plugin.json).
  Use a host-prepared SecretRef for `apiKey`. An unavailable configured secret
  fails closed. A custom endpoint with no configured key stays unauthenticated.
- `src/client.ts`, `src/local.ts`, and `src/transport.ts` implement remote and
  local System One requests. Custom API roots such as `/typesafe/v1` retain
  their path and gain the `/systemone` suffix. Bare loopback origins use the
  local Kev path `/v1/systemone` without a credential.
- Authenticated custom endpoints require HTTPS except for `localhost`,
  `127.0.0.1`, and `[::1]`. The transport pins `localhost` resolution to
  loopback addresses. Preserve exact-origin policy, redirect rejection, and
  ambient proxy bypass for custom endpoints.

## Upstream tracking & provenance

This fork started with the complete 24-file import (`e8b98df`) of
[OpenClaw v2026.10.5 `extensions/typesafe`][upstream] at
`1b58cb9a1b4f4353e1add63c8506db4d890962e8`. Preserve the OpenClaw Foundation
copyright notice in [LICENSE](LICENSE).

The fork's current host and plugin SDK pin is `2026.12.10` in
[`package.json`](package.json). The fork uses `DecisionProviderV1` in
[`src/decisions.ts`](src/decisions.ts) and reads custom endpoints from
`plugins.entries.typesafe.config`. The [official 2026.12.10 adapter][upstream-2026-12-10]
at `0f68edcaed4adacaf1ce2df4d887bf603949b664` uses `DecisionProviderV2`.
Its plugin `baseUrl` accepts a loopback origin for Kev, and custom remote
endpoints use `models.providers.typesafe`. Porting V2 is a separate
implementation change.

1. On each OpenClaw or TypeSafe upgrade, check `openclaw/openclaw`
   `extensions/typesafe` and the official `@openclaw/typesafe` package for new
   versions or commits. Check the host decision-model SDK for contract changes.
2. Review any updates against the recorded baseline using commit diffs or
   changelogs.
3. Port any new behavior or fixes this fork needs.
4. Update this guide's recorded upstream version or commit in the same change
   or PR. Update the README too wherever it records that baseline.

[upstream]: https://github.com/openclaw/openclaw/tree/v2026.10.5/extensions/typesafe
[upstream-2026-12-10]: https://github.com/openclaw/openclaw/tree/0f68edcaed4adacaf1ce2df4d887bf603949b664/extensions/typesafe

## Local verification

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test --maxWorkers=1 --no-file-parallelism
pnpm run build
pnpm run test:plugin-loader
pnpm exec prettier --check .
pnpm pack --dry-run
```
