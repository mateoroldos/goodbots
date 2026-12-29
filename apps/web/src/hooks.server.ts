import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import type { Cookies, RequestEvent } from "@sveltejs/kit";
import type { Handle, HandleServerError, ServerInit } from "@sveltejs/kit/hooks";
import { Devices } from "@goodbots/core/devices";
import { Cause, Effect, Option } from "effect";
import { layerWebCrypto, SecureRandom } from "effect/crypto/SecureRandom";
import { Gate } from "#lib/server/gate.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";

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

/** Says which address goodbots answers at, as a wrong `GOODBOTS_HTTP_ORIGIN` shows here first. */
const misdirected = (received: string | null) => {
  Effect.runSync(
    Effect.logWarning("Refused a request for another host").pipe(
      // Not whole: anyone can send one, and long.
      Effect.annotateLogs({ received: received?.slice(0, 100), expected: host }),
    ),
  );

  return new Response(
    `goodbots answers at ${GOODBOTS_HTTP_ORIGIN}, and this came for another host. If you moved it, set GOODBOTS_HTTP_ORIGIN to its new address and restart it.\n`,
    { status: 403 },
  );
};

/** The device that asks, if it is signed in. */
const signedIn = (cookies: Cookies) =>
  CoreRuntime.run(
    Devices.Service.use((devices) =>
      Effect.transposeOption(Option.map(Session.read(cookies), devices.of)),
    ).pipe(Effect.map(Option.flatten)),
  );

/** Answers a request that needs no device, unless it is too long. */
const answerOpen = async (event: RequestEvent, resolve: Parameters<Handle>[0]["resolve"]) => {
  const { request } = event;

  if (request.body === null) {
    return resolve(event);
  }

  const { method, signal } = request;
  const body = await Gate.shortBody(request.body);

  return body === undefined
    ? new Response("This is too long.\n", { status: 413 })
    : resolve({ ...event, request: new Request(request, { method, signal, body }) });
};

/**
 * What every request passes, in this order: its Host is the origin's, which stops DNS rebinding; no other site is behind
 * it; and it comes from a device that is signed in, but for the few paths `Gate` names.
 */
export const handle: Handle = async ({ event, resolve }) => {
  const { request, cookies, locals } = event;
  const received = request.headers.get("host");

  if (received !== host) {
    return guarded(misdirected(received));
  }

  if (Gate.isForAgents(request)) {
    return guarded(await answerOpen(event, resolve));
  }

  if (Gate.isForeign(request, GOODBOTS_HTTP_ORIGIN)) {
    return guarded(new Response("Another site asked for this.\n", { status: 403 }));
  }

  if (Gate.isOpen(request)) {
    return guarded(await answerOpen(event, resolve));
  }

  let device = await signedIn(cookies);
  let whole = event;

  // A request can hold its body back for minutes, and its device be signed out meanwhile: it counts once it is whole.
  if (Option.isSome(device) && request.body !== null) {
    const { method, signal } = request;
    const body = await request.arrayBuffer();

    whole = { ...event, request: new Request(request, { method, signal, body }) };
    device = await signedIn(cookies);
  }

  if (Option.isNone(device)) {
    return guarded(Gate.refused(request));
  }

  locals.device = device.value;

  const response = guarded(await resolve(whole));

  // Nothing you see here is left in the browser for who uses it once you signed out.
  response.headers.set("cache-control", "no-store");

  return response;
};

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
