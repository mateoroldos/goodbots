import { defineEnvVars } from "@sveltejs/kit/env";

/** This computer, which no one else can listen in on. */
const ownComputer = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const variables = defineEnvVars({
  /**
   * The address you open goodbots at, as an origin; only its host is answered, over https or on this computer. The Bun adapter reads it before the app
   * starts, so `bun run start` repeats this default: without it, the adapter assumes https and refuses every form.
   */
  GOODBOTS_HTTP_ORIGIN: {
    schema: (value = "http://127.0.0.1:4321") => {
      if (!URL.canParse(value)) {
        throw new Error(`GOODBOTS_HTTP_ORIGIN is not an address: ${value}`);
      }

      const { protocol, hostname, origin } = new URL(value);

      // Plain http would carry what signs you in where anyone on the way can read it.
      if (protocol !== "https:" && !(protocol === "http:" && ownComputer.has(hostname))) {
        throw new Error(
          `GOODBOTS_HTTP_ORIGIN has to start with https:// unless you open goodbots on the computer it runs on: ${value}`,
        );
      }

      return origin;
    },
  },
  /** What goes before a command goodbots shows, where it runs in a container: `docker compose exec goodbots`. */
  GOODBOTS_COMMAND_PREFIX: { public: true, schema: (value = "") => value },
  /** The commit a Docker image was built from, which the image sets itself. */
  GOODBOTS_COMMIT: { public: true, schema: (value = "") => value },
});
