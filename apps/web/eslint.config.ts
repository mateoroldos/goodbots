// ESLint covers what oxlint cannot read: Svelte markup and Svelte-specific rules.
// oxlint runs first and owns JavaScript and TypeScript rules, including in <script>.
import tsParser from "@typescript-eslint/parser";
import oxlint from "eslint-plugin-oxlint";
import svelte from "eslint-plugin-svelte";
import { defineConfig } from "eslint/config";

export default defineConfig([
  // shadcn-svelte generates components/ui; it stays as generated so `shadcn-svelte add` diffs cleanly.
  { ignores: [".svelte-kit/**", "build/**", "src/lib/components/ui/**"] },
  { files: ["src/**/*.{svelte,ts}"], extends: [svelte.configs.recommended] },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.svelte.ts"],
    languageOptions: { parser: tsParser },
  },
  {
    files: ["src/**/*.svelte", "src/**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: tsParser, extraFileExtensions: [".svelte"] } },
  },
  // Keep last: turns off every ESLint rule oxlint already runs.
  ...(await oxlint.buildFromConfigFile(
    new URL("../../oxlint.config.ts", import.meta.url).pathname,
  )),
]);
