import cloudflare from "@cloudflare/oxlint-config";
import { effectNative, recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare, recommended, effectNative],
  env: cloudflare.env,
  rules: {
    "oxc/no-barrel-file": "error",
    "vitest/no-restricted-vi-methods": [
      "error",
      { mock: "Use substitute Layers instead of module mocks." },
    ],
  },
});
