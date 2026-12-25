import { FetchFailed } from "@goodbots/domain/web";
import { Dial } from "@goodbots/net/dial";
import { Array, Deferred, Effect, Option } from "effect";
import { HttpClientRequest, HttpClientResponse } from "effect/http";

/** The most redirects followed for one page. */
const hops = 5;

/** How long an address has to answer before the next is tried beside it. */
const perAddress = "5 seconds";

/** The most bytes of a page read, after unpacking. */
export const bodyBytes = 5 * 1024 * 1024;

/** What a site may put into a sentence the model reads: one short word, such as `br`. */
const plainWords = /^[a-z][a-z0-9-]{0,15}$/;

const userAgent = "goodbots (+https://github.com/mateoroldos/goodbots)";

/** A page as it came, before anything reads it as text. */
export interface Fetched {
  /** The address that answered, after redirects. */
  readonly url: string;
  /** Its `Content-Type`, when it sent one. */
  readonly type: Option.Option<string>;
  /** Its bytes, unpacked, up to 5 MiB. */
  readonly body: Uint8Array;
  /** Whether the page went on past 5 MiB. */
  readonly bodyCut: boolean;
}

/** Reads `stream` up to `most` bytes, and says whether more was there. */
const read = async (stream: ReadableStream<Uint8Array>, most: number, signal: AbortSignal) => {
  const reader = stream.getReader();
  const chunks: Array<Uint8Array> = [];
  let size = 0;

  signal.addEventListener("abort", () => void reader.cancel().catch(() => undefined));

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      return { body: Buffer.concat(chunks), bodyCut: false };
    }

    if (size + value.byteLength > most) {
      chunks.push(value.subarray(0, most - size));
      await reader.cancel();

      return { body: Buffer.concat(chunks), bodyCut: true };
    }

    chunks.push(value);
    size += value.byteLength;
  }
};

/** Stops reading an answer nobody wants. A body that already broke can't be cancelled; that changes nothing. */
const dropped = (answer: Response) =>
  Effect.promise(() => answer.body?.cancel().catch(() => undefined) ?? Promise.resolve());

/**
 * Reads a page from the public web, and never from this machine or its network: each address a name has is checked,
 * the request goes to the address that was checked and no other, and every redirect is checked the same way. At most
 * 5 redirects, 30 seconds and 5 MiB. Sends no cookies, no credentials and no body.
 */
export const make =
  (options: Dial.Options) =>
  (
    start: string,
    follows: (to: string) => boolean = () => true,
  ): Effect.Effect<Fetched, FetchFailed> => {
    const failed = (reason: FetchFailed["reason"], detail: string) =>
      new FetchFailed({ url: start, reason, detail });

    const hop = (url: URL, followed: number): Effect.Effect<Fetched, FetchFailed> =>
      Effect.gen(function* () {
        const led = followed === 0 ? "This address is" : "The page redirected to an address";

        const blocked = (note: string) =>
          failed(
            "blocked",
            `${led} on a private network or the machine itself (${note}), which goodbots doesn't read.`,
          );

        if (url.protocol !== "http:" && url.protocol !== "https:") {
          return yield* failed("blocked", `${led} not a web page (${url.protocol}).`);
        }

        if (url.username !== "" || url.password !== "") {
          return yield* failed("blocked", `${led} carrying a user name or a password.`);
        }

        const unreached = failed(
          "unreachable",
          "The site couldn't be reached (the connection failed).",
        );

        const addresses = yield* Dial.checked(options, url).pipe(
          Effect.catchTags({
            "Dial.Blocked": ({ note }) => Effect.fail(blocked(note)),
            "Dial.NoSuchHost": () =>
              Effect.fail(failed("unreachable", "The site couldn't be reached (no such host).")),
          }),
        );

        const request = HttpClientRequest.get(url.href).pipe(
          HttpClientRequest.setHeaders({
            "user-agent": userAgent,
            // A site that can serve markdown saves the conversion.
            accept:
              "text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.8, */*;q=0.1",
            // Both unpack as a stream; Bun's own unpacking hands a compressed bomb over whole.
            "accept-encoding": "gzip, deflate",
          }),
        );

        const dial = (address: string) =>
          Effect.andThen(
            Dial.reached(options, url, address),
            Dial.send(options, url, address, request),
          ).pipe(Effect.mapError(() => unreached));

        // Every address was checked, so each is tried in turn.
        const last = Array.lastNonEmpty(addresses);

        const response = yield* Array.reduceRight(
          addresses.slice(0, -1),
          dial(last),
          (rest, address) =>
            Effect.gen(function* () {
              const gone = yield* Deferred.make<void>();

              // One that accepts the connection and says nothing doesn't spend the page's whole time: the next is
              // tried beside it. It is still waited for, as a site slow to answer may be the only one that does.
              return yield* Effect.race(
                Effect.tapError(dial(address), () => Deferred.succeed(gone, undefined)),
                Effect.andThen(
                  Effect.raceFirst(Effect.sleep(perAddress), Deferred.await(gone)),
                  rest,
                ),
              );
            }),
        );

        const web = yield* Effect.orDie(Effect.fromOption(HttpClientResponse.toWeb(response)));
        const location = response.headers["location"];

        if (response.status >= 300 && response.status < 400 && location !== undefined) {
          yield* dropped(web);

          if (followed === hops) {
            return yield* failed("redirects", `The page redirected more than ${hops} times.`);
          }

          if (!URL.canParse(location, url.href)) {
            return yield* failed(
              "blocked",
              "The page redirected to something that isn't an address.",
            );
          }

          const next = new URL(location, url);

          if (!follows(next.href)) {
            return yield* new FetchFailed({
              url: start,
              reason: "redirects",
              to: next.href,
              detail: `The page redirects to ${next.href.slice(0, 300)}, on a site this thread doesn't trust yet, so goodbots stopped. To go on, fetch that address: it asks the user first.`,
            });
          }

          return yield* hop(next, followed + 1);
        }

        if (response.status < 200 || response.status >= 300) {
          yield* dropped(web);

          // The code only: the words after it are the site's to choose.
          return yield* failed("status", `The site answered ${response.status}.`);
        }

        const packed = response.headers["content-encoding"] ?? "identity";

        if (packed !== "gzip" && packed !== "deflate" && packed !== "identity") {
          yield* dropped(web);

          return yield* failed(
            "type",
            `The site packed the page in a way goodbots can't read${plainWords.test(packed) ? ` (${packed})` : ""}.`,
          );
        }

        const stream =
          web.body === null || packed === "identity"
            ? web.body
            : web.body.pipeThrough(new DecompressionStream(packed));

        const { body, bodyCut } =
          stream === null
            ? { body: new Uint8Array(), bodyCut: false }
            : yield* Effect.tryPromise({
                try: (signal) => read(stream, bodyBytes, signal),
                catch: () => failed("unreachable", "The page stopped arriving before its end."),
              });

        yield* Effect.logInfo("Fetched a page").pipe(
          Effect.annotateLogs({
            host: url.hostname,
            status: response.status,
            bytes: body.byteLength,
            bodyCut,
          }),
        );

        return {
          url: url.href,
          type: Option.fromUndefinedOr(response.headers["content-type"]),
          body,
          bodyCut,
        };
      });

    return Effect.suspend(() =>
      URL.canParse(start)
        ? hop(new URL(start), 0)
        : Effect.fail(failed("blocked", "This isn't a web address.")),
    ).pipe(
      Effect.timeoutOrElse({
        duration: "30 seconds",
        orElse: () => Effect.fail(failed("timeout", "The page took longer than 30 seconds.")),
      }),
    );
  };

export * as Guarded from "./guarded.ts";
