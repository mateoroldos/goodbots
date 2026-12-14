import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    sveltekit({
      compilerOptions: { runes: true },
      // A single-page app: `apps/server` owns the data, the browser renders it.
      adapter: adapter({ fallback: "index.html" }),
    }),
  ],
  server: {
    // Host becomes the server's own; Origin stays this page's, which the server allows in dev.
    proxy: { "/api": { target: "http://127.0.0.1:4321", changeOrigin: true } },
  },
});
