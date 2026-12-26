import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({
  /**
   * The address you open goodbots at, as an origin; only its host is answered. The Bun adapter reads it before the app
   * starts, so `bun run start` repeats this default: without it, the adapter assumes https and refuses every form.
   */
  GOODBOTS_HTTP_ORIGIN: {
    schema: (value = "http://127.0.0.1:4321") => {
      if (!URL.canParse(value)) {
        throw new Error(`GOODBOTS_HTTP_ORIGIN is not an address: ${value}`);
      }

      return new URL(value).origin;
    },
  },
});
