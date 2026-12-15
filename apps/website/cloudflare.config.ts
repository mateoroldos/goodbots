import { defineConfig } from "cf/config";

// A static site: `cf deploy ./dist` uploads the Astro build as an assets-only Worker.
export default defineConfig({
  worker: {
    name: "goodbots-website",
    compatibilityDate: "2026-12-15",
    assets: { notFoundHandling: "404-page" },
  },
});
