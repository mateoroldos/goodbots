import dns from "node:dns";
import net from "node:net";
import { Array, Data, Effect, Option, Result } from "effect";
import type { HttpClientRequest } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientRequest as Request } from "effect/http";
import { Addresses } from "./addresses.ts";

/** The most addresses of one name tried. */
const attempts = 3;

/** How long an address has to accept the connection. */
const toConnect = "5 seconds";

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
const systemConnect: Connect = (address, port) =>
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

/** What a caller may reach, and how. */
export interface Options {
  readonly client: HttpClient.HttpClient;
  /** The addresses of a name. */
  readonly resolve: Resolve;
  readonly connect?: Connect | undefined;
  /** Opens your own network and machine, never cloud metadata. */
  readonly privateOk: boolean;
  /** The networks this machine sits on, read from its interfaces each time unless given. */
  readonly networks?: ReadonlyArray<string> | undefined;
  /** More networks to refuse, whatever `privateOk` says. */
  readonly refused?: ReadonlyArray<string> | undefined;
  /** A certificate authority to trust besides the system's. */
  readonly ca?: string | undefined;
}

/** Where a name leads isn't allowed: which address, and what kind it is. */
export class Blocked extends Data.TaggedError("Dial.Blocked")<{ readonly note: string }> {}

/** Nothing has this name. */
export class NoSuchHost extends Data.TaggedError("Dial.NoSuchHost") {}

/** An address didn't accept the connection, or broke it before it answered. */
export class Unreached extends Data.TaggedError("Dial.Unreached") {}

/** `url`'s host without brackets or a last dot, and whether it is an address and no name. */
const hostOf = (url: URL) => {
  const host = url.hostname
    .replaceAll(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();

  return { host, isAddress: Addresses.isAddress(host) };
};

/** The first few addresses `url` leads to, in the order to try them. All it has were checked: one that isn't allowed refuses the name. */
export const checked = Effect.fnUntraced(function* (options: Omit<Options, "client">, url: URL) {
  const { host, isAddress } = hostOf(url);
  const name = isAddress ? Option.none() : Addresses.nameRefusal(host, options.privateOk);

  if (Option.isSome(name)) {
    return yield* new Blocked({ note: `${host}, ${name.value}` });
  }

  const addresses = isAddress
    ? [host]
    : yield* Effect.mapError(options.resolve(host), () => new NoSuchHost());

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
    return yield* new Blocked({ note: refusals[0] });
  }

  const order = Array.take(Array.dedupe(Addresses.ordered(addresses, networks)), attempts);

  return Array.isArrayNonEmpty(order) ? order : yield* new NoSuchHost();
});

/** Whether `address`, one `checked` gave for `url`, accepts a connection. */
export const reached = ({ connect = systemConnect }: Options, url: URL, address: string) => {
  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);

  // Bun's fetch has no limit on connecting alone, so the address is tried first: one that never accepts costs a few
  // seconds, not the request's whole time, and a server slow to answer is still waited for.
  return connect(address, port).pipe(
    Effect.timeoutOrElse({ duration: toConnect, orElse: () => Effect.fail(new Unreached()) }),
    Effect.mapError(() => new Unreached()),
  );
};

/**
 * Sends `request`, meant for `url`, to `address`, one `checked` gave for it. It names the address, so no second lookup
 * can answer differently. Follows no redirect, and leaves the body as packed as it came.
 */
export const send = (
  { client, ca }: Options,
  url: URL,
  address: string,
  request: HttpClientRequest.HttpClientRequest,
) => {
  const { host, isAddress } = hostOf(url);
  const pinned = new URL(url.href);
  pinned.hostname = address.includes(":") ? `[${address}]` : address;

  if (pinned.hostname === url.hostname && !isAddress) {
    return Effect.die(`The request to ${host} couldn't be pinned to its checked address.`);
  }

  // As text, so the query reaches the server as it was written.
  return client
    .execute(request.pipe(Request.setUrl(pinned.href), Request.setHeader("host", url.host)))
    .pipe(
      // SAFETY: Bun's fetch reads `decompress` and `tls`, which the standard RequestInit doesn't name; Effect hands
      // the object to fetch as it is.
      Effect.provideService(FetchHttpClient.RequestInit, {
        redirect: "manual",
        decompress: false,
        // The certificate is checked against the name, though the request names the address.
        tls: { serverName: isAddress ? undefined : host, ca },
      } as RequestInit),
      // A server gets no trace of goodbots' own spans, and no span records the address.
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      Effect.mapError(() => new Unreached()),
    );
};

export * as Dial from "./dial.ts";
