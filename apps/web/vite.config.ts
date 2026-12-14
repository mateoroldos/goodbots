import adapter from "@sveltejs/adapter-bun";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { String } from "effect";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Libraries under node_modules keep their own mode.
        runes: ({ filename }) => (String.includes("/node_modules/")(filename) ? undefined : true),
        experimental: { async: true },
      },
      // One Bun process serves the pages and runs core. `GOODBOTS_HTTP_HOST` and `GOODBOTS_HTTP_PORT` override the address; `GOODBOTS_HTTP_ORIGIN` must match it.
      adapter: adapter({
        envPrefix: "GOODBOTS_HTTP_",
        serverOptions: { hostname: "127.0.0.1", port: 4321 },
      }),
      experimental: { remoteFunctions: true },
    }),
  ],
});
