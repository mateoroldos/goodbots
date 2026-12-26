import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { dev } from "$app/env";
import type { Handle, HandleServerError, ServerInit } from "@sveltejs/kit/hooks";
import { Cause, Effect } from "effect";
import { layerWebCrypto, SecureRandom } from "effect/crypto/SecureRandom";
import { CoreRuntime } from "#lib/server/runtime.ts";

export const init: ServerInit = CoreRuntime.start;

const { host } = new URL(GOODBOTS_HTTP_ORIGIN);

/**
 * Headers on every response. No other site may frame a page, so none can trick you into clicking Approve; the browser
 * takes each response as the type it says; links out tell no other site which page you were on. Not `no-referrer`, which
 * makes a browser send `Origin: null` on a POST, and Kit refuses those.
 */
const guarded = (response: Response) => {
  response.headers.set("content-security-policy", "frame-ancestors 'none'");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "same-origin");

  return response;
};

/**
 * Answers 403 to any Host but the origin's, which stops DNS rebinding. In dev, Vite's `server.allowedHosts` does the same.
 * Kit itself refuses a foreign Origin on forms and remote functions.
 */
export const handle: Handle = ({ event, resolve }) =>
  dev || event.request.headers.get("host") === host
    ? Promise.resolve(resolve(event)).then(guarded)
    : guarded(new Response(null, { status: 403 }));

/** A defect gets an incident id: the log holds the cause under it, and the error message names it. Expected errors keep Kit's defaults. */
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

  // In the message, so even Kit's fallback page, shown when the root layout fails, carries it.
  return { message: `Something broke in goodbots. The server log has it as ${incidentId}.` };
};
