import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { ConfigSchema } from "./config.js";
import { resolveRuntimeConfig } from "./credentials.js";
import { createDecisionProvider } from "./decisions.js";

export default definePluginEntry({
  id: "typesafe",
  name: "TypeSafe AI",
  description: "Typed decision provider for hosted Jev and local System One models.",
  configSchema: { jsonSchema: { ...ConfigSchema } },
  register(api) {
    api.registerDecisionProvider(
      createDecisionProvider(() => resolveRuntimeConfig(api.runtime.config.current())),
    );
  },
});
