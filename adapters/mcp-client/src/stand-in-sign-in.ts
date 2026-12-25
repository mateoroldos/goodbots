import { createHash, randomUUID } from "node:crypto";

import { Effect, Schema } from "effect";

const decodeClient = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ redirect_uris: Schema.NonEmptyArray(Schema.String) })),
);

/** What waits for its code to be used. */
interface Allowed {
  readonly client: string;
  readonly returnTo: string;
  readonly challenge: string;
}

/** Fields of an answer, with what they hold instead. */
type Changes = Readonly<Record<string, Schema.Json>>;

const noChange: Changes = {};

const refusing = (error: string) => Response.json({ error }, { status: 400 });

/**
 * A server on this machine that signs you in: it registers who asks, shows a page to allow or decline, checks the proof,
 * and takes each code and renewal token once. Set what it does next on what it returns.
 */
export const make = (origin: string, resource: string) => {
  const clients = new Map<string, ReadonlyArray<string>>();
  /** The clients that have to give a secret, and how: in a header or among the fields. */
  const secrets = new Map<string, { readonly secret: string; readonly isInHeader: boolean }>();
  const codes = new Map<string, Allowed>();
  const access = new Set<string>();
  const renewals = new Map<string, string>();

  const state = {
    /** What it writes in place of its own words when it gives a token. */
    odd: noChange,
    /** What it does before it answers a request for a token. */
    before: Effect.void,
    /** How many times it gave another access for a renewal token. */
    renewed: 0,
    /** Answers a request for a token in place of doing it. */
    down: false,
  };

  const given = (client: string) => {
    const token = `access-${randomUUID()}`;
    const renewal = `renewal-${randomUUID()}`;

    access.add(token);
    renewals.set(renewal, client);

    return Response.json({
      access_token: token,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: renewal,
      ...state.odd,
    });
  };

  /** Where your browser goes back to once you allowed or declined what `asked`, the address it was sent to, asks. */
  const answerTo = (asked: string, isAllowed: boolean) => {
    const { searchParams: params } = new URL(asked);
    const client = params.get("client_id") ?? "";
    const returnTo = params.get("redirect_uri") ?? "";

    if (
      clients.get(client)?.includes(returnTo) !== true ||
      params.get("code_challenge_method") !== "S256" ||
      params.get("resource") !== resource
    ) {
      return undefined;
    }

    const back = new URL(returnTo);

    back.searchParams.set("state", params.get("state") ?? "");
    back.searchParams.set("iss", origin);

    if (isAllowed) {
      const code = randomUUID();

      codes.set(code, { client, returnTo, challenge: params.get("code_challenge") ?? "" });
      back.searchParams.set("code", code);
    } else {
      back.searchParams.set("error", "access_denied");
    }

    return back.href;
  };

  /** Who asks, when it shows that it is. */
  const clientOf = (form: URLSearchParams, authorization: string | null) => {
    const [id = "", secret] = Buffer.from(authorization?.replace(/^Basic /, "") ?? "", "base64")
      .toString()
      .split(":")
      .map(decodeURIComponent);

    const client = form.get("client_id") ?? id;
    const wanted = secrets.get(client);

    return wanted === undefined ||
      wanted.secret === (wanted.isInHeader ? secret : form.get("client_secret"))
      ? client
      : undefined;
  };

  const token = (form: URLSearchParams, authorization: string | null) => {
    const client = clientOf(form, authorization);

    if (client === undefined) {
      return refusing("invalid_client");
    }

    if (form.get("grant_type") === "refresh_token") {
      const renewal = form.get("refresh_token") ?? "";

      if (renewals.get(renewal) !== client) {
        return refusing("invalid_grant");
      }

      renewals.delete(renewal);
      state.renewed += 1;

      return given(client);
    }

    const code = form.get("code") ?? "";
    const allowed = codes.get(code);

    const proof = createHash("sha256")
      .update(form.get("code_verifier") ?? "")
      .digest("base64url");

    codes.delete(code);

    return allowed?.client === client &&
      allowed.returnTo === form.get("redirect_uri") &&
      allowed.challenge === proof
      ? given(client)
      : refusing("invalid_grant");
  };

  const methods: ReadonlyArray<string> = ["none"];

  const server = {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: methods,
  };

  const documents: ReadonlyArray<readonly [string, Schema.Json]> = [
    [
      "/.well-known/oauth-protected-resource/mcp",
      { resource, authorization_servers: [origin], scopes_supported: ["read", "write"] },
    ],
    ["/.well-known/oauth-authorization-server", server],
  ];

  return Object.assign(state, {
    documents,
    access,
    renewals,
    answerTo,
    /** Knows `id` as an app you registered yourself, and says that it takes secrets as `methods`. */
    allow: (id: string, secret: string, returnTo: string, methods: ReadonlyArray<string>) => {
      clients.set(id, [returnTo]);
      secrets.set(id, { secret, isInHeader: methods.includes("client_secret_basic") });
      server.token_endpoint_auth_methods_supported = methods;
    },
    /** Whether `authorization` holds an access it gave and still takes. */
    knows: (authorization: string | null) =>
      access.has(authorization?.replace(/^Bearer /, "") ?? ""),
    /** What it answers to `request`, or nothing when the request isn't about signing in. */
    answer: async (request: {
      readonly url: string;
      readonly headers: { readonly get: (name: string) => string | null };
      readonly text: () => Promise<string>;
    }) => {
      const { pathname } = new URL(request.url);

      if (pathname === "/register") {
        const id = randomUUID();

        clients.set(id, decodeClient(await request.text()).redirect_uris);

        return Response.json({ client_id: id }, { status: 201 });
      }

      if (pathname === "/token") {
        await Effect.runPromise(state.before);

        return state.down
          ? new Response(null, { status: 503 })
          : token(new URLSearchParams(await request.text()), request.headers.get("authorization"));
      }

      if (pathname === "/authorize") {
        const [allow, decline] = [answerTo(request.url, true), answerTo(request.url, false)];

        return allow === undefined || decline === undefined
          ? refusing("invalid_request")
          : new Response(
              `<h1>Notes</h1><p>goodbots wants to read and write your notes.</p>` +
                `<p><a href="${Bun.escapeHTML(allow)}">Allow</a> <a href="${Bun.escapeHTML(decline)}">Decline</a></p>`,
              { headers: { "content-type": "text/html; charset=utf-8" } },
            );
      }

      return undefined;
    },
  });
};

export type SignIn = ReturnType<typeof make>;

export * as StandInSignIn from "./stand-in-sign-in.ts";
