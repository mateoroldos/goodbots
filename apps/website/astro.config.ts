import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Static output: Cloudflare serves `dist/` as assets, so no adapter.
export default defineConfig({
  integrations: [svelte()],
  vite: { plugins: [tailwindcss()] },
});
