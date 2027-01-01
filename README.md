# TypeSafe AI for OpenClaw

TypeSafe provides Boolean, Choice, and Score judgments through OpenClaw's
shared decision-model API. Use it with hosted TypeSafe AI Jev, a local Kev
System One server, or a compatible router such as Bifrost. Supported hosted
Jev models also accept PNG and JPEG images through Decision V2.

OpenClaw supplies the `decision_evaluate` tool when an agent has an effective
`decisionModel` and its tool policy and harness permit it. See the
[decision-model documentation][decision-models] for rubrics and API semantics.

## Fork provenance and version

This standalone fork targets OpenClaw `2026.12.27` and uses the prepared Decision V2
API (`contractVersion: 2`).

- **Initial upstream import** preserved all 24 files from
  [OpenClaw v2026.10.5][initial] at `1b58cb9a1b4f4353e1add63c8506db4d890962e8`.
- **Last reviewed / aligned upstream baseline** is [OpenClaw v2026.12.27][aligned]
  at tag commit `b93f6a2acf78c6d9ade22814545d6303f463cdae` and
  [`@openclaw/typesafe@2026.12.27`][upstream-package].
- From `v2026.12.21` to `v2026.12.27`, upstream `extensions/typesafe` changed only release version metadata (zero functional code changes). Previously, from `v2026.12.18` to `v2026.12.21`, changes
  only `assets/icon.png` and `package.json`. Runtime code and
  `openclaw.plugin.json` are identical across both tags.

### Differences from upstream

- System One Boolean answers may include optional `noul.confidence` from 0 to 1,
  as returned by Bifrost's Gemini Decision 1. OpenClaw receives the same Boolean
  probability regardless of that field.
- System One HTTP outside loopback permits only anonymous requests with built-in
  headers. Credentials, auth overrides, and any additional or configured
  headers, including `Accept-Language`, require HTTPS.
- Legacy Kev and credential-bearing loopback HTTP use direct guarded fetch with
  `localhost` pinned to IPv4 and IPv6 loopback. They ignore ambient HTTP(S) proxy
  variables and return `unavailable` before dispatch while OpenClaw's managed
  proxy is active, when the prepared route specifies a proxy, or when it
  explicitly sets `allowPrivateNetwork: false`.

[Bifrost #11229][bifrost-issue] tracks `noul.confidence` in Bifrost Boolean
answers, which this fork accepts. [OpenClaw #218109][openclaw-issue] is a related
schema compatibility report about the separate `truncated` field in Lemonade
answers. Both issues were open at the 2026-12-16 review.

Before switching to the official `@openclaw/typesafe` distribution, confirm it
provides both transport safeguards described above. Use the official distribution
for the following provider checks.

- For Bifrost, require a successful Boolean evaluation through the actual route.
  Test with `noul.confidence` while the route emits it, or without the field after
  the route stops emitting it.
- For Lemonade, require a successful evaluation through the actual route for every
  answer type the deployment uses (Boolean, Choice, or Score). Test each of those
  types with `truncated` while the route emits it.

Retain the OpenClaw Foundation copyright notice when maintaining or redistributing
the fork.

## Install the fork from source

Use OpenClaw `2026.12.27` and the pnpm release declared in `package.json`.

```sh
git clone https://github.com/ani6439walc/openclaw-plugin-typesafe.git
cd openclaw-plugin-typesafe
pnpm install --frozen-lockfile
pnpm run build
openclaw plugins install --link .
```

The linked installation loads `dist/index.js` from this checkout. Rebuild after
changing source files.

The official distribution uses `openclaw plugins install @openclaw/typesafe`
or the ClawHub install spec `clawhub:@openclaw/typesafe`. See the
[official TypeSafe AI setup guide][official] when switching distributions.

## Configure an endpoint

### Hosted Jev

Enable the plugin, put the hosted TypeSafe credential's SecretRef in
`plugins.entries.typesafe.config.apiKey`, and select `typesafe/jev-latest` as
the agent's `decisionModel`. Evaluations send supplied evidence to TypeSafe AI
and incur its normal usage charges.

### Local Kev

Set `plugins.entries.typesafe.config.baseUrl` to a loopback origin such as
`http://127.0.0.1:8009`, omit `apiKey`, and select `typesafe/kev-latest`.
The plugin appends `/v1/systemone` and sends no hosted credential. Start Kev
separately with the desired checkpoint. The model selection labels requests.

### Custom System One provider

Set `models.providers.typesafe.baseUrl` to the API root and
`models.providers.typesafe.apiKey` to a SecretRef when the endpoint requires
authentication. Use `models: []` and select the router's model ID as
`decisionModel`.

```json
{
  "plugins": {
    "entries": {
      "typesafe": { "enabled": true }
    }
  },
  "models": {
    "providers": {
      "typesafe": {
        "baseUrl": "https://decision.example.com/typesafe/v1",
        "apiKey": {
          "source": "env",
          "provider": "default",
          "id": "SYSTEM_ONE_TOKEN"
        },
        "models": []
      }
    }
  },
  "agents": { "defaults": { "decisionModel": "typesafe/gemini-decision-1" } }
}
```

The adapter appends `/systemone` to the API root and supplies `/v1` for
origin-only URLs. If your router requires a provider prefix, select
`typesafe/gemini/gemini-decision-1` to send the model ID
`gemini/gemini-decision-1`. For a custom endpoint, configure auth, network
policy, proxy, and TLS through the shared provider request settings. Use HTTPS
and a server you trust to receive the supplied evidence. Omit the provider
`apiKey` for an unauthenticated endpoint. The custom route uses its own credential.

### Migrate from the previous fork configuration

1. For a custom System One service, move `baseUrl` and its `apiKey` SecretRef
   from `plugins.entries.typesafe.config` to `models.providers.typesafe`, then
   add `models: []`. Remove the moved fields from the plugin config.
2. Keep any plugin-level `timeoutMs` setting. A provider-level `timeoutSeconds`
   overrides it for the custom route.
3. Keep a plugin-level `baseUrl` only for an existing local Kev server. It
   accepts a loopback origin without an API path. A configured
   `models.providers.typesafe` route takes precedence.
4. Keep the intended agent `decisionModel` and verify a small Boolean decision
   after upgrading. Hosted Jev without a custom route keeps its plugin-level
   `apiKey`.

## Local development and GitHub checks

Run `pnpm install` when dependencies change and use the following commands
from the fork checkout.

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

The test script runs Vitest serially. CI checks formatting, types, tests, the
built entry and static validator load, and package contents on Node.js 24 and 26.
See the [contributor guide](AGENTS.md) for the four-step upstream upgrade
checklist and validator maintenance.

The live hosted text and image tests are opt-in. With a TypeSafe-issued
`TYPESAFE_API_KEY` injected by your secret manager, run
`OPENCLAW_LIVE_TEST=1 pnpm run test src/decisions.live.test.ts`. The two
synthetic requests use the hosted account's allowance. The default test run
skips both live requests.

[initial]: https://github.com/openclaw/openclaw/tree/v2026.10.5/extensions/typesafe
[aligned]: https://github.com/openclaw/openclaw/tree/b93f6a2acf78c6d9ade22814545d6303f463cdae/extensions/typesafe
[upstream-package]: https://www.npmjs.com/package/@openclaw/typesafe/v/2026.12.27
[bifrost-issue]: https://github.com/maximhq/bifrost/issues/11229
[openclaw-issue]: https://github.com/openclaw/openclaw/issues/218109
[official]: https://docs.openclaw.ai/plugins/typesafe
[decision-models]: https://docs.openclaw.ai/concepts/decision-models
