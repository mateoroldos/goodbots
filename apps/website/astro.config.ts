import svelte from "@astrojs/svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Static output: Cloudflare serves `dist/` as assets, so no adapter.
export default defineConfig({
  // Where Cloudflare serves it: the sharing tags need whole addresses.
  site: "https://goodbots-website.mateoroldos19.workers.dev",
  integrations: [svelte()],
  vite: { plugins: [tailwindcss()] },
});
