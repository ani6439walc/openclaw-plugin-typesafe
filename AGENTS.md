# TypeSafe contributor guide

TypeSafe registers a provider for OpenClaw's shared decision-model API. See the
[README](README.md) for endpoint setup and migration instructions.

## Source and runtime boundaries

- [src/index.ts](src/index.ts) registers the prepared Decision V2 provider
  (`contractVersion: 2`). [src/decisions.ts](src/decisions.ts) binds the configured
  route and catalog facts, then loads the client on first evaluation.
- [src/client.ts](src/client.ts) uses the SDK's `evaluateDecisionHttp` executor
  for hosted and custom providers, with SDK guarded fetch for legacy Kev and
  credential-bearing loopback HTTP.
  [src/decision-codec.ts](src/decision-codec.ts) handles System One request and
  answer adaptation, including referenced PNG and JPEG assets for supported hosted Jev models.
- Custom System One endpoints and their SecretRefs use `models.providers.typesafe`.
  That route takes precedence and uses its own credential. The plugin-level
  `baseUrl` accepts a loopback origin for Kev. The plugin-level `apiKey` is the
  hosted Jev SecretRef. Keep these settings aligned with the [manifest](openclaw.plugin.json).
- [src/schema.ts](src/schema.ts) uses the checked-in static validators compiled
  from [src/schema-definition.ts](src/schema-definition.ts). Regenerate both
  `schema-validator.generated.js` and `schema-validator.generated.d.ts` using the
  pinned upstream [static validator generator][generator] when changing the schema.
  The build copies both files into the flat `dist/` directory. Generation runs
  during maintenance and validation runs without code generation at runtime.
- Response and `usage` metadata may be additive. The answer schema stays strict.

## Upstream tracking & provenance

This fork started with the complete 24-file import (`e8b98df`) of
[OpenClaw v2026.10.5 `extensions/typesafe`][upstream] at
`1b58cb9a1b4f4353e1add63c8506db4d890962e8`. Preserve the OpenClaw Foundation
copyright notice in [LICENSE](LICENSE).

**Last reviewed / aligned upstream baseline** is [OpenClaw v2026.12.10][aligned].

- Tag commit `0f68edcaed4adacaf1ce2df4d887bf603949b664`
- Last change to `extensions/typesafe` at `d574845b4b3227508978cd18b743610c2c9616fd`
- Upstream `main` comparison commit `b298844f1536393db2b36efb4cdf61aa5f68fa24`
- Shared directory tree `0756e44c4c478bc2c75ee69f0d8774711b05e434`

### Differences from upstream

- System One Boolean responses may include optional `noul.confidence` in
  `[0, 1]` for providers such as Bifrost Gemini Decision 1. OpenClaw still reads
  the Noul probability as `probabilityTrue`.
- Non-loopback System One requests require HTTPS for credentials, auth overrides,
  unrecognized headers, or headers whose source cannot be verified. Anonymous
  HTTP accepts built-in non-authentication headers and verified literal strings
  from the authored configuration for `Accept`, `Accept-Language`, `Content-Type`,
  `User-Agent`, `X-Request-ID`, `X-Correlation-ID`, `Traceparent`, `Tracestate`,
  and `TypeSafe-Danger-Zone-Long-Context` with `true` or `false`. SecretRefs and
  environment substitutions require HTTPS, even after the host resolves them.
- Legacy Kev and credential-bearing loopback HTTP use direct guarded fetch with
  `localhost` pinned to IPv4 and IPv6 loopback. They ignore ambient HTTP(S) proxy
  variables and return `unavailable` before dispatch while OpenClaw's managed
  proxy is active, when the prepared route specifies a proxy, or when it
  explicitly sets `allowPrivateNetwork: false`.

Retire both transport guards once the shared SDK provides them. Recheck the
schema patch after a compatible release fixes [Bifrost #11229][bifrost-issue]
or [OpenClaw #218109][openclaw-issue]. See the [README](README.md) for the switch to
`@openclaw/typesafe`.

1. On each OpenClaw or TypeSafe upgrade, check `openclaw/openclaw`
   `extensions/typesafe` and the official `@openclaw/typesafe` package for new
   versions or commits. Check the host decision-model SDK for contract changes.
2. Review any updates against the recorded baseline using commit diffs or
   changelogs.
3. Port the new behavior and fixes this fork needs. Verify whether the Noul
   compatibility patch and transport guards can be retired.
4. Update the recorded upstream version and commit in this guide and the README
   in the same change.

[upstream]: https://github.com/openclaw/openclaw/tree/v2026.10.5/extensions/typesafe
[aligned]: https://github.com/openclaw/openclaw/tree/0f68edcaed4adacaf1ce2df4d887bf603949b664/extensions/typesafe
[generator]: https://github.com/openclaw/openclaw/blob/0f68edcaed4adacaf1ce2df4d887bf603949b664/scripts/generate-static-validators.mts
[bifrost-issue]: https://github.com/maximhq/bifrost/issues/11229
[openclaw-issue]: https://github.com/openclaw/openclaw/issues/218109

## Local verification

Run `pnpm install` first if dependencies have changed, then run these checks in order.

```sh
pnpm install --frozen-lockfile
pnpm run format
pnpm exec prettier --check .
pnpm run typecheck
pnpm run test
pnpm run build
pnpm run test:plugin-loader
pnpm pack --dry-run
```

After committing, run `git diff --check main..HEAD` and `git status --short`.
