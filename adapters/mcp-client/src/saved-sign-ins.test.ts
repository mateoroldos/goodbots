import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ConnectionId, Disconnected } from "@goodbots/domain/connection";
import { NoSignIn } from "@goodbots/domain/sign-in";
import { Deferred, Effect, Exit, Fiber, FileSystem, Layer, Option, Redacted, Scope } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { SavedSignIns } from "./saved-sign-ins.ts";
import { StandInServer } from "./stand-in.ts";

const notes = ConnectionId.make("notes");
const returnTo = "http://127.0.0.1:4321/connections/callback";
const ended = Disconnected.cases.NeedsSignIn.make({ why: "ended" });

/** A service that signs you in, and the sign-ins in a folder of their own. */
const signing = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = `${yield* fileSystem.makeTempDirectoryScoped()}/connections`;

  const server = yield* Effect.acquireRelease(
    Effect.sync(() => StandInServer.serve({ signsIn: true })),
    (server) => Effect.sync(() => server.stop()),
  );

  const service = yield* Effect.orDie(Effect.fromNullishOr(server.signIn));
  const signIns = yield* SavedSignIns.make(folder);

  const start = signIns.start(notes, server.url, returnTo, Option.none());

  const back = (goTo: string, isAllowed = true) => service.answerTo(goTo, isAllowed) ?? "";

  const signIn = Effect.flatMap(start, ({ goTo, browser }) => signIns.finish(back(goTo), browser));

  return { folder, server, service, signIns, start, back, signIn, fileSystem };
});

/** Why `answer` signs no one in. */
const whyNot = (
  signIns: Effect.Success<ReturnType<typeof SavedSignIns.make>>,
  answer: string,
  browser: string,
) => Effect.map(Effect.flip(signIns.finish(answer, browser)), ({ why }) => why);

const layer = Layer.mergeAll(BunServices.layer, FetchHttpClient.layer, layerWebCrypto);

it.layer(layer)("signing in", (it) => {
  it.effect("gives the service's token to the connection at its address, from a private file", () =>
    Effect.gen(function* () {
      const { folder, server, service, signIns, signIn, fileSystem } = yield* signing;

      assert.isTrue(Option.isNone(yield* signIns.tokensOf(notes, server.url).now));
      assert.strictEqual(yield* signIn, notes);

      const token = yield* signIns.tokensOf(notes, server.url).now;

      assert.isTrue(Option.exists(token, (token) => service.access.has(Redacted.value(token))));
      assert.isTrue(Option.isNone(yield* signIns.tokensOf(notes, "https://other.example/mcp").now));

      const [file, inside] = yield* Effect.all([
        fileSystem.stat(`${folder}/notes.json`),
        fileSystem.stat(folder),
      ]);

      assert.deepStrictEqual([file.mode & 0o777, inside.mode & 0o777], [0o600, 0o700]);

      yield* signIns.forget(notes);
      assert.isTrue(Option.isNone(yield* signIns.tokensOf(notes, server.url).now));
    }).pipe(Effect.scoped),
  );

  it.effect(
    "takes an answer once, in time, from the browser that started and the server asked",
    () =>
      Effect.gen(function* () {
        const { signIns, start, back } = yield* signing;
        const notWaiting = NoSignIn.cases.NotWaiting.make({});

        const first = yield* start;
        const second = yield* start;
        const answer = back(second.goTo);
        const forged = new URL(answer);

        // The first gave way to the second.
        assert.deepStrictEqual(yield* whyNot(signIns, back(first.goTo), first.browser), notWaiting);
        assert.deepStrictEqual(yield* whyNot(signIns, answer, first.browser), notWaiting);
        assert.strictEqual(yield* signIns.finish(answer, second.browser), notes);
        assert.deepStrictEqual(yield* whyNot(signIns, answer, second.browser), notWaiting);

        const third = yield* start;

        forged.search = new URL(back(third.goTo)).search;
        forged.searchParams.set("iss", "https://other.example");
        assert.isTrue(
          NoSignIn.guards.Unsuitable(yield* whyNot(signIns, forged.href, third.browser)),
        );

        const fourth = yield* start;
        const declined = back(fourth.goTo, false);

        assert.deepStrictEqual(
          yield* whyNot(signIns, declined, fourth.browser),
          NoSignIn.cases.Declined.make({}),
        );

        const fifth = yield* start;

        yield* TestClock.adjust("10 minutes");
        assert.deepStrictEqual(yield* whyNot(signIns, back(fifth.goTo), fifth.browser), notWaiting);
      }).pipe(Effect.scoped),
  );

  it.effect("renews an access once for all who need it, before it ends or once it is refused", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const value = Effect.map(now, Option.map(Redacted.value));
      const first = yield* value;

      yield* TestClock.adjust("59 minutes");

      const [second, same] = yield* Effect.all([value, value], { concurrency: "unbounded" });

      assert.notDeepEqual(second, first);
      assert.deepStrictEqual([second, service.renewed], [same, 1]);

      const refused = Option.getOrThrow(yield* now);

      const [third, other] = yield* Effect.all([after(refused), after(refused)], {
        concurrency: "unbounded",
      });

      assert.deepStrictEqual([Redacted.value(third), service.renewed], [Redacted.value(other), 2]);
    }).pipe(Effect.scoped),
  );

  it.effect("stops a request at once while its access is renewed, and keeps the new one", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);
      const asked = yield* Deferred.make<void>();
      const answer = yield* Deferred.make<void>();

      service.before = Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(answer));

      const stopped = yield* Effect.forkChild(after(token));

      yield* Deferred.await(asked);
      yield* Fiber.interrupt(stopped);

      const waiting = yield* Effect.forkChild(after(token), { startImmediately: true });

      yield* Deferred.succeed(answer, undefined);

      const renewed = yield* Fiber.join(waiting);

      assert.isTrue(service.access.has(Redacted.value(renewed)));
      assert.strictEqual(service.renewed, 1);
    }).pipe(Effect.scoped),
  );

  it.effect("tells all who wait at once when a service doesn't renew an access in 30 seconds", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);
      const asked = yield* Deferred.make<void>();

      service.before = Effect.andThen(Deferred.succeed(asked, undefined), Effect.never);

      const waiting = yield* Effect.forkChild(
        Effect.all([Effect.flip(after(token)), Effect.flip(after(token))], { concurrency: 2 }),
      );

      yield* Deferred.await(asked);
      yield* TestClock.adjust("30 seconds");

      const noAnswer = Disconnected.cases.NoAnswer.make({});

      assert.deepStrictEqual(yield* Fiber.join(waiting), [noAnswer, noAnswer]);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    { does: "keeps a renewal the service answers as goodbots stops", isAnswered: true },
    { does: "stops after 10 seconds, whatever a renewal waits for", isAnswered: false },
  ])("$does", ({ isAnswered }) =>
    Effect.gen(function* () {
      const { folder, server, service, signIns, signIn } = yield* signing;
      const scope = yield* Scope.make();
      const stopped = yield* Scope.provide(SavedSignIns.make(folder), scope);

      yield* signIn;

      const { now } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);
      const asked = yield* Deferred.make<void>();
      const answer = yield* Deferred.make<void>();

      service.before = Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(answer));

      yield* Effect.forkChild(stopped.tokensOf(notes, server.url).after(token));
      yield* Deferred.await(asked);

      const stopping = yield* Effect.forkChild(Scope.close(scope, Exit.void), {
        startImmediately: true,
      });

      yield* TestClock.adjust("9 seconds");
      yield* isAnswered ? Deferred.succeed(answer, undefined) : TestClock.adjust("1 second");
      yield* Fiber.join(stopping);

      const kept = Option.getOrThrow(yield* now);

      assert.strictEqual(Redacted.value(kept) !== Redacted.value(token), isAnswered);
    }).pipe(Effect.scoped),
  );

  it.effect("renews an access that lives less than a minute after half its life", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      service.odd = { expires_in: 40 };
      yield* signIn;

      const { now } = signIns.tokensOf(notes, server.url);

      yield* TestClock.adjust("19 seconds");
      yield* now;
      assert.strictEqual(service.renewed, 0);

      yield* TestClock.adjust("1 second");
      yield* now;
      assert.strictEqual(service.renewed, 1);
    }).pipe(Effect.scoped),
  );

  it.effect("saves no access that can't be sent", () =>
    Effect.gen(function* () {
      const { server, service, signIns, start, back } = yield* signing;

      service.odd = { access_token: "access\r\nx-other: 1" };

      const { goTo, browser } = yield* start;

      assert.isTrue(NoSignIn.guards.Unsuitable(yield* whyNot(signIns, back(goTo), browser)));
      assert.isTrue(Option.isNone(yield* signIns.tokensOf(notes, server.url).now));
    }).pipe(Effect.scoped),
  );

  it.effect(
    "refuses an answer that names another server, though the service never said it names itself",
    () =>
      Effect.gen(function* () {
        const { server, signIns, start, back } = yield* signing;
        const { origin } = new URL(server.url);

        server.documents.set("/.well-known/oauth-authorization-server", {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          code_challenge_methods_supported: ["S256"],
        });

        // Its page can send your browser on to an honest one, which sends you back with a code of its own.
        const first = yield* start;
        const other = new URL(back(first.goTo));

        other.searchParams.set("iss", "https://other.example");
        assert.isTrue(
          NoSignIn.guards.Unsuitable(yield* whyNot(signIns, other.href, first.browser)),
        );

        const second = yield* start;
        const silent = new URL(back(second.goTo));

        silent.searchParams.delete("iss");
        assert.strictEqual(yield* signIns.finish(silent.href, second.browser), notes);
      }).pipe(Effect.scoped),
  );

  it.effect("keeps a sign-in you delete deleted, whatever a service still answers", () =>
    Effect.gen(function* () {
      const { server, service, signIns, start, back, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);
      const asked = yield* Deferred.make<void>();
      const answer = yield* Deferred.make<void>();

      service.before = Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(answer));

      const renewing = yield* Effect.forkChild(after(token));

      yield* Deferred.await(asked);

      const forgetting = yield* Effect.forkChild(signIns.forget(notes), { startImmediately: true });

      yield* Deferred.succeed(answer, undefined);
      yield* Fiber.join(renewing);
      yield* Fiber.join(forgetting);
      assert.isTrue(Option.isNone(yield* now));

      const { goTo, browser } = yield* start;

      yield* signIns.forget(notes);
      assert.deepStrictEqual(
        yield* whyNot(signIns, back(goTo), browser),
        NoSignIn.cases.NotWaiting.make({}),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("signs you in where a service writes when an access ends as a text", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      service.odd = { expires_in: "3600" };
      yield* signIn;
      yield* TestClock.adjust("59 minutes");
      service.odd = { expires_in: null, refresh_token: "" };

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);

      assert.strictEqual(service.renewed, 1);
      // Given no other, it keeps the renewal token it had, which this service takes once.
      assert.deepStrictEqual(yield* Effect.flip(after(token)), ended);
    }).pipe(Effect.scoped),
  );

  it.effect("spends no renewal token while it can't save the next one", () =>
    Effect.gen(function* () {
      const { folder, server, service, signIns, signIn, fileSystem } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);

      yield* fileSystem.makeDirectory(`${folder}/notes.json.next`);
      assert.deepStrictEqual(yield* Effect.flip(after(token)), Disconnected.cases.Broke.make({}));
      assert.strictEqual(service.renewed, 0);

      yield* fileSystem.remove(`${folder}/notes.json.next`, { recursive: true });
      yield* after(token);
      assert.strictEqual(service.renewed, 1);
    }).pipe(Effect.scoped),
  );

  it.effect("ends a sign-in whose renewal gave an access that can't be sent", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);

      service.odd = { access_token: "access\r\nx-other: 1" };

      assert.deepStrictEqual(yield* Effect.flip(after(token)), ended);
      assert.deepStrictEqual(yield* Effect.flip(now), ended);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps a sign-in the service can't renew now, and ends one it won't", () =>
    Effect.gen(function* () {
      const { server, service, signIns, signIn } = yield* signing;

      yield* signIn;

      const { now, after } = signIns.tokensOf(notes, server.url);
      const token = Option.getOrThrow(yield* now);

      service.down = true;
      assert.deepStrictEqual(
        yield* Effect.flip(after(token)),
        Disconnected.cases.NoAnswer.make({}),
      );
      assert.isTrue(Option.isSome(yield* now));

      service.down = false;
      service.renewals.clear();
      assert.deepStrictEqual(yield* Effect.flip(after(token)), ended);
      assert.deepStrictEqual(yield* Effect.flip(now), ended);
    }).pipe(Effect.scoped),
  );

  it.effect.each([{ methods: ["client_secret_basic"] }, { methods: ["client_secret_post"] }])(
    "signs in as an app of your own, its secret given the way the service takes it: $methods",
    ({ methods }) =>
      Effect.gen(function* () {
        const { server, service, signIns, back } = yield* signing;
        const own = { id: "yours", secret: Redacted.make("sk-placeholder: not a key") };

        service.allow(own.id, "sk-placeholder: not a key", returnTo, methods);

        const { goTo, browser } = yield* signIns.start(
          notes,
          server.url,
          returnTo,
          Option.some(own),
        );

        yield* signIns.finish(back(goTo), browser);

        const { now, after } = signIns.tokensOf(notes, server.url);

        yield* after(Option.getOrThrow(yield* now));
        assert.strictEqual(service.renewed, 1);
      }).pipe(Effect.scoped),
  );
});
