import dns from "node:dns";
import net from "node:net";
import { FetchFailed } from "@goodbots/domain/web";
import { Array, Deferred, Effect, Option, Result } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Addresses } from "./addresses.ts";

/** The most redirects followed for one page. */
const hops = 5;

/** The most addresses of one name tried. */
const attempts = 3;

/** How long an address has to accept the connection. */
const toConnect = "5 seconds";

/** How long an address has to answer before the next is tried beside it. */
const perAddress = "5 seconds";

/** The most bytes of a page read, after unpacking. */
export const bodyBytes = 5 * 1024 * 1024;

/** What a site may put into a sentence the model reads: one short word, such as `br`. */
const plainWords = /^[a-z][a-z0-9-]{0,15}$/;

const userAgent = "goodbots (+https://github.com/mateoroldos/goodbots)";

/** The addresses a name has, all of them. */
export type Resolve = (host: string) => Effect.Effect<ReadonlyArray<string>, unknown>;

/** What the machine's own resolver answers. */
export const systemResolve: Resolve = (host) =>
  Effect.map(
    Effect.tryPromise(() => dns.promises.lookup(host, { all: true, verbatim: true })),
    (found) => Array.map(found, ({ address }) => address),
  );

/** Opens a connection to a checked address, and lets it go. */
export type Connect = (address: string, port: number) => Effect.Effect<void, unknown>;

/** A TCP connection from this machine. */
export const systemConnect: Connect = (address, port) =>
  Effect.callback<void, unknown>((resume) => {
    const socket = net.connect({ host: address, port });

    socket.once("connect", () => {
      socket.destroy();
      resume(Effect.void);
    });

    socket.once("error", (error) => {
      resume(Effect.fail(error));
    });

    return Effect.sync(() => socket.destroy());
  });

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
 *
 * - `resolve`: the addresses of a name.
 * - `privateOk`: `GOODBOTS_WEB_PRIVATE=allow`, which opens your own network and machine, never cloud metadata.
 * - `networks`: the networks this machine sits on, read from its interfaces at each fetch unless given.
 * - `refused`: more networks to refuse (`GOODBOTS_WEB_REFUSE`), whatever `privateOk` says.
 * - `ca`: a certificate authority to trust besides the system's.
 */
export const make =
  (options: {
    readonly client: HttpClient.HttpClient;
    readonly resolve: Resolve;
    readonly connect?: Connect | undefined;
    readonly privateOk: boolean;
    readonly networks?: ReadonlyArray<string> | undefined;
    readonly refused?: ReadonlyArray<string> | undefined;
    readonly ca?: string | undefined;
  }) =>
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

        const host = url.hostname
          .replaceAll(/^\[|\]$/g, "")
          .replace(/\.$/, "")
          .toLowerCase();

        const literal = Addresses.isAddress(host);
        const name = literal ? Option.none() : Addresses.nameRefusal(host, options.privateOk);

        if (Option.isSome(name)) {
          return yield* blocked(`${host}, ${name.value}`);
        }

        const addresses = literal
          ? [host]
          : yield* Effect.mapError(options.resolve(host), () =>
              failed("unreachable", "The site couldn't be reached (no such host)."),
            );

        // One bad answer refuses the name: picking the good one would let a second lookup pick the other.
        const networks = options.networks ?? Addresses.own();

        const refusals = Array.filterMap(addresses, (address) =>
          Result.fromOption(
            Option.map(
              Addresses.refusal(address, options.privateOk, networks, options.refused),
              (why) => `${address}, ${why}`,
            ),
            () => undefined,
          ),
        );

        if (Array.isArrayNonEmpty(refusals)) {
          return yield* blocked(refusals[0]);
        }

        const unreached = failed(
          "unreachable",
          "The site couldn't be reached (the connection failed).",
        );

        /** The request to one checked address. It names the address, so no second lookup can answer differently. */
        const dial = (address: string) => {
          const pinned = new URL(url.href);
          pinned.hostname = address.includes(":") ? `[${address}]` : address;

          if (pinned.hostname === url.hostname && !literal) {
            return Effect.die(`The request to ${host} couldn't be pinned to its checked address.`);
          }

          const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);

          // Bun's fetch has no limit on connecting alone, so the address is tried first: one that never accepts
          // costs a few seconds, not the page's whole time, and a site slow to answer is still waited for.
          const reached = (options.connect ?? systemConnect)(address, port).pipe(
            Effect.timeoutOrElse({ duration: toConnect, orElse: () => Effect.fail(unreached) }),
            Effect.mapError(() => unreached),
          );

          const asked = options.client
            .execute(
              // As text, so the query reaches the site as it was written.
              HttpClientRequest.get(pinned.href).pipe(
                HttpClientRequest.setHeaders({
                  host: url.host,
                  "user-agent": userAgent,
                  // A site that can serve markdown saves the conversion.
                  accept:
                    "text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.8, */*;q=0.1",
                  // Both unpack as a stream; Bun's own unpacking hands a compressed bomb over whole.
                  "accept-encoding": "gzip, deflate",
                }),
              ),
            )
            .pipe(
              // SAFETY: Bun's fetch reads `decompress` and `tls`, which the standard RequestInit doesn't name; Effect
              // hands the object to fetch as it is.
              Effect.provideService(FetchHttpClient.RequestInit, {
                redirect: "manual",
                decompress: false,
                // The certificate is checked against the name, though the request names the address.
                tls: { serverName: literal ? undefined : host, ca: options.ca },
              } as RequestInit),
              // A site gets no trace of goodbots' own spans, and no span records the address.
              Effect.provideService(HttpClient.TracerPropagationEnabled, false),
              Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
              Effect.mapError(() => unreached),
            );

          return Effect.andThen(reached, asked);
        };

        // Every address was checked, so each is tried in turn, and only the first few.
        const order = Array.take(Array.dedupe(Addresses.ordered(addresses, networks)), attempts);
        const last = order.at(-1);

        if (last === undefined) {
          return yield* failed("unreachable", "The site couldn't be reached (no such host).");
        }

        const response = yield* Array.reduceRight(order.slice(0, -1), dial(last), (rest, address) =>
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
          Effect.annotateLogs({ host, status: response.status, bytes: body.byteLength, bodyCut }),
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
