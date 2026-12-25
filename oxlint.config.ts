import cloudflare from "@cloudflare/oxlint-config";
import { effectNative, recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

const runByHand = "Tests run Effects through it.effect or it.layer.";

export default defineConfig({
  extends: [cloudflare, recommended, effectNative],
  env: cloudflare.env,
  ignorePatterns: [
    ...cloudflare.ignorePatterns,
    "tools/oxlint/anti-slop/**",
    "**/.svelte-kit/**",
    "**/build/**",
    "**/.astro/**",
    "**/dist/**",
    "packages/ui/src/ui/**",
  ],
  jsPlugins: [
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    { name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
  ],
  overrides: [
    {
      // Svelte's runes are compiler globals inside <script>.
      files: ["**/*.svelte"],
      globals: {
        $props: "readonly",
        $state: "readonly",
        $derived: "readonly",
        $effect: "readonly",
        $bindable: "readonly",
      },
    },
    {
      // Astro injects `Astro` into component frontmatter.
      files: ["**/*.astro"],
      globals: { Astro: "readonly" },
    },
    {
      // Written beside a person's tools, without Effect: it takes any schema, input and answer, and tells them apart itself.
      files: ["packages/tool/src/**"],
      rules: {
        "anti-slop/no-unknown-parameters": "off",
        "anti-slop/no-runtime-typeof": "off",
        "anti-slop-effect/no-manual-tag-comparison": "off",
        "anti-slop-effect/no-manual-tagged-construction": "off",
        "@nkzw/no-instanceof": "off",
        "quality/no-known-value-widening": "off",
        "quality/no-unknown-returns": "off",
        "quality/no-unsafe-dictionary-type": "off",
      },
    },
    {
      files: ["**/*.test.ts"],
      rules: {
        "no-restricted-properties": [
          "error",
          { object: "Effect", property: "runPromise", message: runByHand },
          { object: "Effect", property: "runPromiseExit", message: runByHand },
          { object: "Effect", property: "runSync", message: runByHand },
          { object: "Effect", property: "runSyncExit", message: runByHand },
          { object: "Effect", property: "runFork", message: runByHand },
          { object: "Effect", property: "runCallback", message: runByHand },
          {
            object: "ManagedRuntime",
            property: "make",
            message: "Tests build services with it.layer.",
          },
        ],
      },
    },
  ],
  rules: {
    // Modules end with `export * as Name from "./name.ts"`, so callers read `Name.Service`, `Name.layer`.
    // no-barrel-file counts that self re-export as a barrel, so it is off too; packages keep no index files.
    "import/no-self-import": "off",
    "oxc/no-barrel-file": "off",
    "vitest/no-restricted-vi-methods": [
      "error",
      { mock: "Use substitute Layers instead of module mocks." },
    ],

    // anti-slop rules that Cloudflare's preset (nkzw `quality/*`) does not carry.
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/prefer-effect-match": "error",
  },
});
