import adapter from "@sveltejs/adapter-bun";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { String } from "effect";
import { defineConfig } from "vite";

export default defineConfig({
  // Only its own address is answered: on the next free port, no page would open.
  server: { port: 5173, strictPort: true },
  // Vitest would load Svelte's server build, which mounts nothing.
  ...(process.env["VITEST"] !== undefined && { resolve: { conditions: ["browser"] } }),
  plugins: [
    tailwindcss(),
    {
      name: "goodbots:sign-in-hint",
      configureServer(server) {
        const printUrls = server.printUrls.bind(server);

        server.printUrls = () => {
          printUrls();

          // goodbots itself starts with the first request, and `bun run open` finds it only then.
          void fetch(new URL("/api/health", server.resolvedUrls?.local[0])).then(
            ({ ok }) =>
              ok && server.config.logger.info("  ➜  To sign in, in another terminal: bun run open"),
            () => undefined,
          );
        };
      },
    },
    {
      // A worker runs from a file of its own, which the server build wouldn't otherwise make: `@goodbots/web-http`
      // converts pages in one, `@goodbots/file-reader` reads PDFs in one, and each looks for it beside the built code.
      name: "goodbots:workers",
      apply: "build",
      applyToEnvironment: (environment) => environment.name === "ssr",
      buildStart() {
        this.emitFile({
          type: "chunk",
          id: "@goodbots/web-http/conversion-worker",
          fileName: "chunks/conversion-worker.js",
        });

        this.emitFile({
          type: "chunk",
          id: "@goodbots/file-reader/pdf-worker",
          fileName: "chunks/pdf-worker.js",
        });
      },
    },
    sveltekit({
      compilerOptions: {
        // Libraries under node_modules keep their own mode.
        runes: ({ filename }) => (String.includes("/node_modules/")(filename) ? undefined : true),
        experimental: { async: true },
      },
      // One Bun process serves the pages and runs core. `GOODBOTS_HTTP_HOST` and `GOODBOTS_HTTP_PORT` override the address; `GOODBOTS_HTTP_ORIGIN` must match it.
      adapter: adapter({
        envPrefix: "GOODBOTS_HTTP_",
        serverOptions: {
          hostname: "127.0.0.1",
          port: 4321,
          // On Linux, Bun would otherwise share a port another goodbots already serves.
          reusePort: false,
          // Room for a file of 20 MB, which a remote function sends in base64 twice over. Without a device, `Gate` takes 2 MB.
          maxRequestBodySize: 37 * 1024 * 1024,
        },
      }),
      experimental: { remoteFunctions: true },
      // A form's redirect would otherwise be relative to the page that sent it, and you may be on another by then.
      paths: { relative: false },
    }),
  ],
});
