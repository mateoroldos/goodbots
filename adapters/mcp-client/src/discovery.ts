import { Array, Effect, Option, Result, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { SignInHttp } from "./sign-in-http.ts";
import { Google } from "./google.ts";

/** What a service says of itself (RFC 9728). */
const Resource = Schema.Struct({
  resource: Schema.String,
  authorization_servers: Schema.NonEmptyArray(Schema.String),
  scopes_supported: Schema.optionalKey(Schema.Array(Schema.String)),
});

/** What the server that signs you in says of itself (RFC 8414). */
const Server = Schema.Struct({
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.optionalKey(Schema.String),
  token_endpoint_auth_methods_supported: Schema.optionalKey(Schema.Array(Schema.String)),
  scopes_supported: Schema.optionalKey(Schema.Array(Schema.String)),
  code_challenge_methods_supported: Schema.optionalKey(Schema.Array(Schema.String)),
  authorization_response_iss_parameter_supported: Schema.optionalKey(Schema.Boolean),
});

/** How a service signs you in, each address checked. */
export interface Discovered {
  /** Who signs you in, as it writes itself: its answer must name it so. */
  readonly issuer: string;
  /** Whether its answers always name it. */
  readonly namesItself: boolean;
  /** Where your browser goes. */
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  /** Where goodbots registers itself. A service without one wants a client you made there. */
  readonly registerUrl: Option.Option<string>;
  /** Whether it takes a client's secret in a header, as it has to unless it says how else (RFC 8414 §2). */
  readonly takesHeader: boolean;
  /** What the token is for. */
  readonly resource: string;
  readonly scopes: ReadonlyArray<string>;
}

/** The value of `name` in what a 401 asks for, as `Bearer scope="read write"`. */
const askedIn = (challenge: string, name: string) => {
  const [, quoted, plain] =
    new RegExp(`(?:^|[\\s,])${name}=(?:"([^"]*)"|([^\\s",]+))`, "i").exec(challenge) ?? [];

  return Option.filter(Option.fromUndefinedOr(quoted ?? plain), (value) => value !== "");
};

/** The well-known address of `name` for `url`: before its path (RFC 8414 §3.1, RFC 9728 §3.1). */
const wellKnown = (url: URL, name: string, path = url.pathname) =>
  `${url.origin}/.well-known/${name}${path.replace(/\/$/, "")}`;

/** Whether `resource` is `url`, or what holds it: its token is for the same service, at the same place. */
const covers = (resource: string, url: URL) => {
  const its = URL.parse(resource);
  const path = its?.pathname.replace(/\/$/, "");

  return (
    its?.origin === url.origin &&
    its.search === "" &&
    (url.pathname === path || url.pathname.startsWith(`${path}/`))
  );
};

/** Whether `said` is the issuer goodbots asked for. Google writes its own once with a last `/` and once without. */
const isIssuer = (said: string, asked: string) =>
  said === asked || (URL.parse(asked)?.pathname === "/" && `${said}/` === asked);

/** The host of `address`, to end a sentence with. The rest is a stranger's words, which would read as goodbots' own. */
const orHost = (address: string) => {
  const url = URL.parse(address);

  return url === null || url.host === "" ? "" : `, ${SignInHttp.hostOf(url)}`;
};

/** Asks for nothing in particular, to be told what the service wants of who asks. */
const knock = (url: string) =>
  HttpClientRequest.post(url, { accept: "application/json, text/event-stream" }).pipe(
    HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", id: 1, method: "ping" }),
  );

/**
 * How the service at `url` signs you in, by the documents it and its server give.
 */
export const discover = Effect.fn("Discovery.discover")(function* (url: string) {
  const service = new URL(url);
  const { send, document, isUsable } = yield* SignInHttp.make(service);

  /** The first of `addresses` with a document that `schema` reads. */
  const documentAt = <A, I>(addresses: ReadonlyArray<string>, schema: Schema.Codec<A, I>) =>
    Effect.findFirstFilter(addresses, (address) =>
      Effect.map(document(address, schema), (found) => Result.fromOption(found, () => undefined)),
    );

  const knocked = yield* send(knock(url));

  const challenge = knocked.status === 401 ? (knocked.headers["www-authenticate"] ?? "") : "";

  const pointed = Option.filter(askedIn(challenge, "resource_metadata"), (address) =>
    URL.canParse(address),
  );

  const resource = yield* documentAt(
    Option.match(pointed, {
      onSome: (address) => [address],
      onNone: () =>
        Array.dedupe([
          wellKnown(service, "oauth-protected-resource"),
          wellKnown(service, "oauth-protected-resource", ""),
        ]),
    }),
    Resource,
  );

  if (Option.isNone(resource)) {
    return yield* SignInHttp.unsuitable("it doesn't say who signs you in");
  }

  if (!covers(resource.value.resource, service)) {
    return yield* SignInHttp.unsuitable(
      `it speaks for another service${orHost(resource.value.resource)}`,
    );
  }

  const [asked] = resource.value.authorization_servers;
  const issuer = URL.parse(asked);

  if (issuer === null) {
    return yield* SignInHttp.unsuitable("it doesn't say who signs you in");
  }

  const host = SignInHttp.hostOf(issuer);

  const server = yield* documentAt(
    Array.dedupe([
      wellKnown(issuer, "oauth-authorization-server"),
      wellKnown(issuer, "openid-configuration"),
      `${issuer.href.replace(/\/$/, "")}/.well-known/openid-configuration`,
    ]),
    Server,
  );

  if (Option.isNone(server)) {
    return yield* SignInHttp.unsuitable(`${host} doesn't say how it signs you in`);
  }

  const said = server.value;

  if (!isIssuer(said.issuer, asked)) {
    return yield* SignInHttp.unsuitable(`${host} says that it is another${orHost(said.issuer)}`);
  }

  if (said.code_challenge_methods_supported?.includes("S256") !== true) {
    return yield* SignInHttp.unsuitable(
      `${host} lacks a protection goodbots needs, PKCE with S256`,
    );
  }

  const goesTo = [
    said.authorization_endpoint,
    said.token_endpoint,
    ...Array.fromNullishOr(said.registration_endpoint),
  ];

  if (!goesTo.every(isUsable)) {
    return yield* SignInHttp.unsuitable(`${host} gives an address without https`);
  }

  // Your yes on another's page is a code for that other one, and goodbots would send it here.
  if (URL.parse(said.authorization_endpoint)?.origin !== issuer.origin) {
    return yield* SignInHttp.unsuitable(
      `${host} sends you to another's page to say yes${orHost(said.authorization_endpoint)}`,
    );
  }

  const wanted = Option.match(askedIn(challenge, "scope"), {
    onSome: (scope) => scope.split(" "),
    onNone: () => resource.value.scopes_supported ?? [],
  });

  const lasting = said.scopes_supported?.includes("offline_access") === true;

  const discovered: Discovered = {
    issuer: said.issuer,
    namesItself: said.authorization_response_iss_parameter_supported === true,
    authorizeUrl: said.authorization_endpoint,
    tokenUrl: said.token_endpoint,
    registerUrl: Option.fromUndefinedOr(said.registration_endpoint),
    takesHeader:
      said.token_endpoint_auth_methods_supported?.includes("client_secret_basic") !== false,
    resource: resource.value.resource,
    // Without it some give a sign-in that ends within the hour.
    scopes: Array.dedupe([
      ...Google.scopesAt(service.host, wanted),
      ...(lasting ? ["offline_access"] : []),
    ]),
  };

  return discovered;
});

export * as Discovery from "./discovery.ts";
