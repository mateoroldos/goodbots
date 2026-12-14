import { defineEnvVars } from "@sveltejs/kit/env";

/** The address the server listens on, also read by the Bun adapter. The Host check answers only these. */
export const variables = defineEnvVars({
  GOODBOTS_HTTP_HOST: { schema: (value) => value ?? "127.0.0.1" },
  GOODBOTS_HTTP_PORT: { schema: (value) => value ?? "4321" },
});
