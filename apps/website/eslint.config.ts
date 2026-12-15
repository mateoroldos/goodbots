// ESLint covers what oxlint cannot read: Svelte and Astro markup, and their own rules.
// oxlint runs first and owns JavaScript and TypeScript rules, including in <script> and frontmatter.
import tsParser from "@typescript-eslint/parser";
import astro from "eslint-plugin-astro";
import oxlint from "eslint-plugin-oxlint";
import svelte from "eslint-plugin-svelte";
import { defineConfig } from "eslint/config";

export default defineConfig([
  // shadcn-svelte generates components/ui; it stays as generated so `shadcn-svelte add` diffs cleanly.
  { ignores: [".astro/**", "dist/**", "src/lib/components/ui/**"] },
  // oxlint's rule set also matches .ts files, so ESLint parses them.
  { files: ["**/*.ts"], languageOptions: { parser: tsParser } },
  { files: ["src/**/*.svelte"], extends: [svelte.configs.recommended] },
  {
    files: ["src/**/*.svelte"],
    languageOptions: { parserOptions: { parser: tsParser, extraFileExtensions: [".svelte"] } },
  },
  { files: ["src/**/*.astro"], extends: [astro.configs.recommended] },
  {
    files: ["src/**/*.astro"],
    languageOptions: { parserOptions: { parser: tsParser, extraFileExtensions: [".astro"] } },
  },
  // Keep last: turns off every ESLint rule oxlint already runs.
  ...(await oxlint.buildFromConfigFile(
    new URL("../../oxlint.config.ts", import.meta.url).pathname,
  )),
]);
