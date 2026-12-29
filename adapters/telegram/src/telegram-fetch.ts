import { Layer, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";

/** How long Telegram has to answer. Reading messages waits for one to come, and a file can be large, so they have longer. */
const patience = { reading: 40_000, file: 60_000, rest: 10_000 };

/** What Bun and the system call a request that no server got. */
const neverLeft = new Set([
  "ConnectionRefused",
  "FailedToOpenSocket",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

/**
 * A request to Telegram, ended by its own clock: a stop of goodbots waits for a message being sent, so nothing else
 * would end it. One that never left is answered as Telegram answers one it did nothing with, since the library takes
 * any other failure to send as one that may have arrived.
 */
const request = async (url: string, init: RequestInit) => {
  const wait = url.endsWith("/getUpdates")
    ? patience.reading
    : url.includes("/file/bot")
      ? patience.file
      : patience.rest;

  const clock = AbortSignal.timeout(wait);
  const signal = init.signal ? AbortSignal.any([init.signal, clock]) : clock;

  try {
    return await fetch(url, { ...init, signal });
  } catch (error) {
    if (Predicate.hasProperty(error, "code") && neverLeft.has(String(error.code))) {
      return Response.json({ ok: false, error_code: 429 }, { status: 429 });
    }

    throw error;
  }
};

export const layer = FetchHttpClient.layer.pipe(
  Layer.provide(
    Layer.succeed(
      FetchHttpClient.Fetch,
      Object.assign(
        (input: string | URL | Request, init: RequestInit = {}) =>
          request(Predicate.hasProperty(input, "url") ? String(input.url) : String(input), init),
        { preconnect: fetch.preconnect },
      ),
    ),
  ),
);

export * as TelegramFetch from "./telegram-fetch.ts";
