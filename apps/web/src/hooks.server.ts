import { GOODBOTS_HTTP_HOST, GOODBOTS_HTTP_PORT } from "$app/env/private";
import { dev } from "$app/env";
import type { Handle, HandleServerError, ServerInit } from "@sveltejs/kit/hooks";
import { Cause, Effect } from "effect";
import { layerWebCrypto, SecureRandom } from "effect/crypto/SecureRandom";
import { CoreRuntime } from "#lib/server/runtime.ts";

export const init: ServerInit = CoreRuntime.start;

/** The Host headers goodbots answers: its own address, and `localhost` when it listens on loopback. */
const served = new Set(
  GOODBOTS_HTTP_HOST === "127.0.0.1"
    ? [`127.0.0.1:${GOODBOTS_HTTP_PORT}`, `localhost:${GOODBOTS_HTTP_PORT}`]
    : [`${GOODBOTS_HTTP_HOST}:${GOODBOTS_HTTP_PORT}`],
);

/**
 * Answers 403 to any other Host, which stops DNS rebinding. In dev, Vite's `server.allowedHosts` does the same.
 * Kit itself refuses a foreign Origin on forms and remote functions.
 */
export const handle: Handle = ({ event, resolve }) =>
  dev || served.has(event.request.headers.get("host") ?? "")
    ? resolve(event)
    : new Response(null, { status: 403 });

/** A defect gets an incident id: the log holds the cause under it, and the page shows it. Expected errors keep Kit's defaults. */
export const handleError: HandleServerError = ({ kind, error }) => {
  if (kind !== "unknown") {
    return;
  }

  const incidentId = Effect.runSync(
    Effect.gen(function* () {
      const random = yield* SecureRandom;
      const id = `inc_${yield* random.uuidV7()}`;

      yield* Effect.logError("A request failed", Cause.die(error)).pipe(
        Effect.annotateLogs({ incidentId: id }),
      );

      return id;
    }).pipe(Effect.provide(layerWebCrypto)),
  );

  return { message: "Something broke in goodbots.", incidentId };
};
