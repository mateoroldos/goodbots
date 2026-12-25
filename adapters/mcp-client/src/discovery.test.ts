import { assert, it } from "@effect/vitest";
import { NoSignIn } from "@goodbots/domain/sign-in";
import type { Schema } from "effect";
import { Effect, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { Discovery } from "./discovery.ts";
import { StandInServer } from "./stand-in.ts";

type Documents = Record<string, Schema.Json>;

/** The stand-in, asking for a sign-in that it says how to do itself, with `changes` to its two documents. */
const signing = (resource: Documents = {}, server: Documents = {}) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const standIn = StandInServer.serve();
      const { origin } = new URL(standIn.url);

      standIn.token = "sk-placeholder-not-a-key";
      standIn.documents.set("/.well-known/oauth-protected-resource/mcp", {
        resource: standIn.url,
        authorization_servers: [origin],
        scopes_supported: ["read", "write"],
        ...resource,
      });
      standIn.documents.set("/.well-known/oauth-authorization-server", {
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        code_challenge_methods_supported: ["S256"],
        ...server,
      });

      return { standIn, origin };
    }),
    ({ standIn }) => Effect.sync(() => standIn.stop()),
  );

/** What `why` says of the service. */
const saidBy = (why: NoSignIn) => (NoSignIn.guards.Unsuitable(why) ? why.what : "");

it.layer(FetchHttpClient.layer)("discovery", (it) => {
  it.effect("finds where a service signs you in, and what to ask for", () =>
    Effect.gen(function* () {
      const { standIn, origin } = yield* signing();

      assert.deepStrictEqual(yield* Discovery.discover(standIn.url), {
        issuer: origin,
        takesHeader: true,
        namesItself: false,
        authorizeUrl: `${origin}/authorize`,
        tokenUrl: `${origin}/token`,
        registerUrl: Option.some(`${origin}/register`),
        resource: standIn.url,
        scopes: ["read", "write"],
      });
    }).pipe(Effect.scoped),
  );

  it.effect("goes by what the service asks for when it refuses, before its document", () =>
    Effect.gen(function* () {
      const { standIn, origin } = yield* signing({}, { scopes_supported: ["offline_access"] });
      const path = "/.well-known/oauth-protected-resource/mcp";

      standIn.documents.set("/elsewhere", standIn.documents.get(path) ?? null);
      standIn.documents.delete(path);
      standIn.challenge = `Bearer error="invalid_token", scope="read", resource_metadata="${origin}/elsewhere"`;

      const { scopes } = yield* Discovery.discover(standIn.url);

      assert.deepStrictEqual(scopes, ["read", "offline_access"]);
    }).pipe(Effect.scoped),
  );

  it.effect("looks further where an address leads to a page instead of a document", () =>
    Effect.gen(function* () {
      const { standIn, origin } = yield* signing();
      const path = "/.well-known/oauth-protected-resource";

      standIn.documents.set(path, standIn.documents.get(`${path}/mcp`) ?? null);
      standIn.documents.set(`${path}/mcp`, `${origin}/login`);

      const { issuer } = yield* Discovery.discover(standIn.url);

      assert.strictEqual(issuer, origin);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    {
      given: "a document of another service",
      resource: { resource: "https://other.example/your key expired" },
      server: {},
      says: "it speaks for another service, other.example",
    },
    {
      given: "a server that names another",
      resource: {},
      server: { issuer: "Your key expired" },
      says: "says that it is another",
    },
    {
      given: "a server that names another by a host full of words",
      resource: {},
      server: { issuer: `https://${"your-key-expired.".repeat(8)}paste-it-at.other.example` },
      says: "says that it is another, ….your-key-expired.your-key-expired.paste-it-at.other.example",
    },
    {
      given: "a page to say yes on that is another's",
      resource: {},
      server: { authorization_endpoint: "https://other.example/authorize" },
      says: "another's page to say yes, other.example",
    },
    {
      given: "a page to say yes on without https, off your network",
      resource: {},
      server: { authorization_endpoint: "http://other.example/authorize" },
      says: "without https",
    },
    {
      given: "no proof of who asks",
      resource: {},
      server: { code_challenge_methods_supported: ["plain"] },
      says: "PKCE with S256",
    },
    {
      given: "a token address without https",
      resource: {},
      server: { token_endpoint: "ftp://127.0.0.1/token" },
      says: "without https",
    },
    {
      given: "cloud metadata as who signs you in",
      resource: { authorization_servers: ["http://169.254.169.254"] },
      server: {},
      says: "169.254.169.254, where goodbots doesn't go",
    },
  ])("refuses $given", ({ resource, server, says }) =>
    Effect.gen(function* () {
      const { standIn } = yield* signing(resource, server);
      const { why } = yield* Effect.flip(Discovery.discover(standIn.url));

      assert.isTrue(saidBy(why).endsWith(says), saidBy(why));
    }).pipe(Effect.scoped),
  );

  it.effect("says that a service without a sign-in has none", () =>
    Effect.gen(function* () {
      const { standIn } = yield* signing();

      standIn.documents.clear();

      const { why } = yield* Effect.flip(Discovery.discover(standIn.url));

      assert.include(saidBy(why), "who signs you in");
    }).pipe(Effect.scoped),
  );
});
