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

**Last reviewed / aligned upstream baseline** is [OpenClaw v2026.12.27][aligned]
and [`@openclaw/typesafe@2026.12.27`][upstream-package].

- Tag commit `b93f6a2acf78c6d9ade22814545d6303f463cdae`.
- From `v2026.12.21` to `v2026.12.27`, upstream `extensions/typesafe` changed only release version metadata (zero functional code changes). Previously, from `v2026.12.18` to `v2026.12.21`, changes
  only `assets/icon.png` and `package.json`. Runtime code and
  `openclaw.plugin.json` are identical across both tags.

The v2026.12.11 baseline was `15f856ab7c63f5817ca790b51c387292725127cb`.
Its latest directory change was `88709b2cf3`.

The v2026.12.10 baseline was `0f68edcaed4adacaf1ce2df4d887bf603949b664`.
Its latest directory change was `d574845b4b3227508978cd18b743610c2c9616fd`.
Upstream `main` at `b298844f1536393db2b36efb4cdf61aa5f68fa24` shared that
directory tree, `0756e44c4c478bc2c75ee69f0d8774711b05e434`.

### Differences from upstream

- System One Boolean responses may include optional `noul.confidence` in
  `[0, 1]` for providers such as Bifrost Gemini Decision 1. OpenClaw still reads
  the Noul probability as `probabilityTrue`.
- Non-loopback System One HTTP permits only anonymous requests with built-in
  headers. Credentials, auth overrides, and any additional or configured
  headers require HTTPS.
- Legacy Kev and credential-bearing loopback HTTP use direct guarded fetch with
  `localhost` pinned to IPv4 and IPv6 loopback. They ignore ambient HTTP(S) proxy
  variables and return `unavailable` before dispatch while OpenClaw's managed
  proxy is active, when the prepared route specifies a proxy, or when it
  explicitly sets `allowPrivateNetwork: false`.

The fork accepts `noul.confidence` to handle Bifrost Boolean answers.
[Bifrost #11229][bifrost-issue] tracks that field.
[OpenClaw #218109][openclaw-issue] is a related schema compatibility report
about the separate `truncated` field in Lemonade answers. Both issues were
open at the 2026-12-16 review.

Before switching to the official `@openclaw/typesafe` distribution, confirm it
provides both transport safeguards described above. Use the official distribution
for the following provider checks.

- For Bifrost, require a successful Boolean evaluation through the actual route.
  Test with `noul.confidence` while the route emits it, or without the field after
  the route stops emitting it.
- For Lemonade, require a successful evaluation through the actual route for every
  answer type the deployment uses (Boolean, Choice, or Score). Test each of those
  types with `truncated` while the route emits it.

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
[aligned]: https://github.com/openclaw/openclaw/tree/b93f6a2acf78c6d9ade22814545d6303f463cdae/extensions/typesafe
[upstream-package]: https://www.npmjs.com/package/@openclaw/typesafe/v/2026.12.27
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

## Prompt cache invariants

This plugin registers the Decision V2 provider only and does not inject session prompt context. Any future prompt or context injection must follow OpenClaw `2026.12.27` `docs/plugins/hooks/prompt-and-session.md` and `docs/reference/prompt-caching.md`:

- **Static system prompt only**: `before_prompt_build` (`systemPrompt`, `prependSystemContext`, `appendSystemContext`) and Context Engine `assemble()` (`systemPromptAddition`) may hold only session-static rules. Per-turn dynamic context (memory recall, environment hints, live state, timestamps) must use `prependContext` or `appendContext`.
- **Append-only history**: Context Engine / message-array handling must never mutate in place (e.g., overwriting with a fresh `Date.now()`) or delete previously sent messages (e.g., `dropMarked()`), except at rebuild boundaries (compaction, `/new`, `/reset`), to avoid non-compaction `historyRewrite` invalidating the prefix cache.
- **Prefix-stability tests**: New or modified context-injecting behavior must include unit tests verifying prefix stability (no non-compaction `historyRewrite`).
