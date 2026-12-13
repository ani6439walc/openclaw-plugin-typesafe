# TypeSafe AI for OpenClaw

## Fork provenance and version

This repository is an independently maintained fork of the
[`extensions/typesafe` directory in OpenClaw v2026.10.5](https://github.com/openclaw/openclaw/tree/v2026.10.5/extensions/typesafe),
maintained under `ani6439walc`. It is not the official OpenClaw distribution.

- **Upstream baseline:** OpenClaw `v2026.10.5`.
- **Upstream commit:** `1b58cb9a1b4f4353e1add63c8506db4d890962e8`.
- **Current plugin version:** `2026.12.10`, aligned with `package.json`.
- **Fork release:** No separate fork release or version tag has been published yet.

The initial import preserved all 24 upstream files byte-for-byte. Subsequent fork
changes are recorded in this repository's Git history. Retain the upstream
copyright notice when maintaining or redistributing this fork.

## Overview

This plugin provides typed decisions with hosted TypeSafe AI Jev models
or a local Kev System One server.
It provides Choice, Score, and Boolean judgments through OpenClaw's shared
decision-model API. Core supplies the provider-neutral `decision_evaluate` agent
tool when the agent has an effective `decisionModel` selection, subject to normal
tool policy and harness capabilities. No separate tool enablement is required.

## Official registry install (upstream only)

Use this command to install the official OpenClaw distribution.

```sh
openclaw plugins install @openclaw/typesafe
```

The official ClawHub install spec is `clawhub:@openclaw/typesafe`. For setup of
the official package, see the [upstream TypeSafe AI guide](https://docs.openclaw.ai/plugins/typesafe).

## Install the fork from source

The fork targets OpenClaw **2026.12.10** and loads the built `dist/index.js`
entry. Use the pnpm release declared in `package.json`.

```sh
git clone https://github.com/ani6439walc/openclaw-plugin-typesafe.git
cd openclaw-plugin-typesafe
pnpm install --frozen-lockfile
pnpm build
openclaw plugins install --link .
```

The linked installation uses this checkout. Rebuild after changing source files.

## Configure the fork

For hosted Jev, enable the plugin, configure a protected TypeSafe credential, and select
`typesafe/jev-latest` as your agent's `decisionModel`. With that selection,
`decision_evaluate` sends supplied evidence to TypeSafe AI and incurs its normal
usage charges. Other providers route evidence according to their own configuration.

For local Kev, configure `plugins.entries.typesafe.config.baseUrl` with the
server's loopback origin, such as `http://127.0.0.1:8009`, omit `apiKey`, and select
`typesafe/kev-latest`. The plugin calls `/v1/systemone` without a hosted credential.
Start the server separately with your chosen checkpoint; the decision-model
selection labels requests and does not download or load a model.

See the [decision-model documentation](https://docs.openclaw.ai/concepts/decision-models)
for rubrics and API semantics.

### Custom System One provider

Configure the endpoint and its credential directly in the plugin settings.
No `models.providers.typesafe` entry is required:

```json
{
  "plugins": {
    "entries": {
      "typesafe": {
        "enabled": true,
        "config": {
          "baseUrl": "https://decision.example.com/typesafe/v1",
          "apiKey": {
            "source": "env",
            "provider": "default",
            "id": "SYSTEM_ONE_TOKEN"
          }
        }
      }
    }
  },
  "agents": { "defaults": { "decisionModel": "typesafe/jev-latest" } }
}
```

For Gemini Decision 1 through a System One router such as Bifrost, set `baseUrl`
to the router's `/typesafe/v1` API root as shown above and select
`typesafe/gemini-decision-1` as the agent's `decisionModel`. The plugin sends
`gemini-decision-1` to the router and supports Boolean, Choice, and Score questions.
If your router requires a provider prefix, select `typesafe/gemini/gemini-decision-1`.
The plugin forwards the configured model ID `gemini/gemini-decision-1` as is.

The adapter appends `/systemone`; origin-only URLs imply `/v1`. Authenticated non-loopback API roots must use HTTPS. HTTP with a credential
is allowed only for `localhost`, `127.0.0.1`, or `[::1]`; `localhost` resolution
is pinned to loopback addresses. `apiKey` accepts a SecretRef prepared by the host, never a
plaintext key. An unavailable configured credential fails closed. Omitting
`apiKey` supports an unauthenticated custom endpoint without inheriting a key
from another route. `timeoutMs` controls the plugin request timeout.

Bare loopback origins retain the local Kev behavior described above: no
credential is sent and local answer conversion is used. To use an authenticated
API with hosted Jev response semantics on loopback, include its API path, such as
`http://127.0.0.1:8009/v1`.

Configuration is read solely from `plugins.entries.typesafe.config`; legacy
`models.providers.typesafe` entries are ignored.

Requests retain exact-origin network policy, redirect rejection, deadlines,
response-size limits, and strict answer validation. Custom API roots bypass
ambient `HTTP_PROXY`, `HTTPS_PROXY`, and `ALL_PROXY` settings; default hosted
requests retain trusted environment-proxy handling.

## Local development and GitHub checks

From the fork checkout, run:

```sh
pnpm typecheck
pnpm format
pnpm test
pnpm build
pnpm test:plugin-loader
```

CI runs formatting, type checks, Vitest, build, loader checks, and a package dry
run on Node.js 24 and 26 for PRs targeting `main` and pushes to `main`.
