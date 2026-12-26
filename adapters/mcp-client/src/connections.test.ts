import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Connections } from "@goodbots/core/connections";
import { ToolSource } from "@goodbots/core/tool-source";
import type { Connection } from "@goodbots/domain/connection";
import {
  ConnectionId,
  ConnectionState,
  LineSecretName,
  Reach,
  SignsIn,
} from "@goodbots/domain/connection";
import type { Settings } from "@goodbots/domain/settings";
import { NoSignIn } from "@goodbots/domain/sign-in";
import {
  Array,
  Config,
  ConfigProvider,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Result,
} from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { McpConnections } from "./connections.ts";
import { StandInServer } from "./stand-in.ts";

const serving = (options?: Parameters<typeof StandInServer.serve>[0]) =>
  Effect.acquireRelease(
    Effect.sync(() => StandInServer.serve(options)),
    (server) => Effect.sync(() => server.stop()),
  );

const line = (id: string, url: string, token?: string): Connection => ({
  id: ConnectionId.make(id),
  enabled: true,
  reach: Reach.cases.Web.make({
    url,
    signsIn:
      token === undefined
        ? SignsIn.cases.AsItAsks.make({})
        : SignsIn.cases.Token.make({ name: LineSecretName.make(token) }),
  }),
});

/** The stand-in program, given `NOTES_KEY`. */
const program: Connection = {
  id: ConnectionId.make("notes"),
  enabled: true,
  reach: Reach.cases.Program.make({
    command: ["bun", new URL("stand-in-program.ts", import.meta.url).pathname],
    env: [LineSecretName.make("NOTES_KEY")],
  }),
};

const install: Settings = {
  model: ["test/model"],
  isModelOpen: true,
  rules: {},
  connections: [],
  warnings: [],
};

/** The sources of a turn that read `connections` in the file. */
const sourcesOf = (...connections: ReadonlyArray<Connection>) =>
  Effect.gen(function* () {
    const sources = yield* ToolSource.Sources;

    return yield* sources({ ...install, connections });
  });

/** What each of `sources` gives: how many tools, or what is wrong. */
const givenBy = (sources: ReadonlyArray<ToolSource.Interface>) =>
  Effect.forEach(sources, ({ list }) =>
    Effect.map(list, ({ tools, problems }) =>
      Array.isReadonlyArrayNonEmpty(problems) ? problems[0].why : tools.length,
    ),
  );

/** Calls the tool `name` of the first of `sources`, and says how that ended. */
const calling = Effect.fnUntraced(function* (
  [source]: ReadonlyArray<ToolSource.Interface>,
  name: string,
  params: { readonly text: string } | { readonly word: string },
) {
  const { list, call } = yield* Effect.orDie(Effect.fromNullishOr(source));
  const { tools } = yield* list;

  const tool = yield* Effect.orDie(
    Effect.fromOption(Array.findFirst(tools, (tool) => tool.name === name)),
  );

  return Result.match(yield* Effect.result(call(tool, params)), {
    onFailure: ({ _tag }) => _tag,
    onSuccess: (said) => said,
  });
});

const adding = (sources: ReadonlyArray<ToolSource.Interface>, text: string) =>
  calling(sources, "notes__add_note", { text });

const finding = (sources: ReadonlyArray<ToolSource.Interface>, word: string) =>
  calling(sources, "notes__find_note", { word });

/** What the program needs: its key, and the way to `bun`. */
const programSecrets = () =>
  new Map([
    ["NOTES_KEY", "sk-placeholder-one"],
    ["PATH", process.env["PATH"] ?? ""],
  ]);

/** Waits until `server` has `count` sessions. */
const having = (server: { readonly sessions: ReadonlySet<string> }, count: number) =>
  Effect.repeat(
    Effect.andThen(
      Effect.yieldNow,
      Effect.promise(() => Bun.sleep(1)),
    ),
    { until: () => server.sessions.size === count },
  );

/** The connections, with the secrets in `saved`, which a test can add to. */
const withSecrets = (saved: Map<string, string> = new Map(), secrets = "/s") =>
  McpConnections.layerConfig({
    workspace: Config.succeed("."),
    secrets: Config.succeed(secrets),
  }).pipe(
    Layer.provide([BunServices.layer, layerWebCrypto]),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.make((path) => {
          const value = saved.get(path.join("_"));

          return Effect.succeed(value === undefined ? undefined : ConfigProvider.makeValue(value));
        }),
      ),
    ),
  );

it.effect("keeps one session for every turn, and calls once more when the server forgot it", () =>
  Effect.gen(function* () {
    const server = yield* serving();
    const notes = line("notes", server.url);

    assert.deepStrictEqual(yield* givenBy(yield* sourcesOf(notes)), [3]);

    const sources = yield* sourcesOf(notes);

    assert.strictEqual(yield* adding(sources, "one"), "Added.");
    assert.strictEqual(server.sessions.size, 1);

    server.sessions.clear();

    assert.strictEqual(yield* adding(sources, "two"), "Added.");
    assert.deepStrictEqual(server.notes, ["one", "two"]);

    server.isForgetful = true;
    assert.strictEqual(yield* adding(sources, "three"), "ToolFailed");
    assert.strictEqual(server.forgotten, 2);
    server.isForgetful = false;

    // It may forget goodbots before the list is read again, too.
    server.sessions.clear();
    yield* TestClock.adjust("10 minutes");
    yield* givenBy(sources);
    yield* having(server, 1);

    assert.deepStrictEqual(yield* givenBy(sources), [3]);
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

it.effect(
  "uses a key from the turn after you save it, and tries a refused one ever less often",
  () => {
    const saved = new Map<string, string>();

    return Effect.gen(function* () {
      const server = yield* serving();

      server.token = "sk-placeholder-not-a-key";

      const given = Effect.flatMap(sourcesOf(line("notes", server.url, "NOTES_TOKEN")), givenBy);

      const before = yield* given;

      saved.set("NOTES_TOKEN", "sk-placeholder-of-another");

      const wrong = yield* given;

      const tried = (times: number) =>
        Effect.repeat(
          Effect.promise(() => Bun.sleep(1)),
          { until: () => server.refused === times },
        );

      yield* TestClock.adjust("5 seconds");
      yield* tried(2);
      yield* TestClock.adjust("9 seconds");

      // Once two others have asked the server, one after the other, so would the first.
      yield* givenBy(
        yield* sourcesOf(
          line("notes", server.url, "NOTES_TOKEN"),
          line("other", server.url),
          line("another", server.url),
        ),
      );

      // Sent over and over, a refused key can lock you out.
      assert.strictEqual(server.refused, 4);
      yield* TestClock.adjust("1 second");
      yield* Effect.repeat(
        Effect.promise(() => Bun.sleep(1)),
        { until: () => server.refused >= 5 },
      );

      saved.set("NOTES_TOKEN", server.token);

      assert.deepStrictEqual(
        [before, wrong, yield* given],
        [["It needs NOTES_TOKEN, and goodbots can't find it."], ["It refused NOTES_TOKEN."], [3]],
      );
    }).pipe(Effect.scoped, Effect.provide(withSecrets(saved)));
  },
);

it.effect("goes on with the others when one is down, and has it back by itself", () =>
  Effect.gen(function* () {
    const server = yield* serving();
    const down = yield* Effect.scoped(serving());

    const sources = yield* sourcesOf(line("notes", server.url), line("down", down.url));

    assert.deepStrictEqual(yield* givenBy(sources), [3, "It didn't answer."]);

    yield* serving({ port: Number(new URL(down.url).port) });
    yield* TestClock.adjust("5 seconds");

    yield* Effect.repeat(givenBy(sources), { until: ([, second]) => second === 3 });
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

it.effect("tries one that failed at once when you ask, without its pause", () =>
  Effect.gen(function* () {
    const connections = yield* Connections.Service;
    const down = yield* Effect.scoped(serving());
    const notes = line("notes", down.url);

    assert.deepStrictEqual(yield* givenBy(yield* sourcesOf(notes)), ["It didn't answer."]);

    yield* serving({ port: Number(new URL(down.url).port) });
    yield* connections.tryNow(notes.id);

    assert.deepStrictEqual(yield* givenBy(yield* sourcesOf(notes)), [3]);
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

it.effect("waits for a server that says nothing once, not at each turn", () =>
  Effect.gen(function* () {
    const silent = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          port: 0,
          hostname: "127.0.0.1",
          fetch: () => new Promise<Response>(() => {}),
        }),
      ),
      // Not waited for: Bun's `stop` never ends while a request has no answer.
      (server) => Effect.sync(() => void server.stop(true)),
    );

    const sources = yield* sourcesOf(line("notes", `http://127.0.0.1:${silent.port}/mcp`));
    const first = yield* Effect.forkChild(Effect.timeoutOption(givenBy(sources), "5 seconds"));

    yield* TestClock.adjust("5 seconds");
    assert.isTrue(Option.isNone(yield* Fiber.join(first)));
    assert.deepStrictEqual(yield* givenBy(sources), ["goodbots is still connecting to it."]);
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

it.effect("leaves a server whose line is turned off, changed or gone", () =>
  Effect.gen(function* () {
    const server = yield* serving();
    const other = yield* serving();
    const notes = line("notes", server.url);

    yield* givenBy(yield* sourcesOf(notes));
    assert.deepStrictEqual(yield* sourcesOf({ ...notes, enabled: false }), []);
    yield* having(server, 0);

    yield* givenBy(yield* sourcesOf(notes));
    assert.deepStrictEqual(yield* givenBy(yield* sourcesOf(line("notes", other.url))), [3]);
    yield* having(server, 0);
    assert.strictEqual(other.sessions.size, 1);

    // As the page does, with no turn after you removed the line.
    assert.deepStrictEqual(yield* (yield* Connections.Service).states([]), []);
    yield* having(other, 0);
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

it.effect("calls nothing on a line that was turned off or changed after the turn began", () =>
  Effect.gen(function* () {
    const server = yield* serving();
    const saved = new Map([["NOTES_TOKEN", "sk-placeholder-one"]]);
    const notes = line("notes", server.url, "NOTES_TOKEN");

    yield* Effect.gen(function* () {
      /** A turn's source and its tool, as it holds them from its start. */
      const turn = Effect.gen(function* () {
        const source = yield* Effect.orDie(Effect.fromNullishOr((yield* sourcesOf(notes))[0]));
        const { tools } = yield* source.list;
        const tool = tools.find(({ name }) => name === "notes__add_note");

        return {
          source,
          add: source.call(yield* Effect.orDie(Effect.fromNullishOr(tool)), { text: "one" }),
        };
      });

      const before = yield* turn;

      yield* sourcesOf({ ...notes, enabled: false });
      yield* having(server, 0);

      const { _tag, note } = yield* Effect.flip(before.add);

      assert.strictEqual(_tag, "ToolFailed");
      assert.include(note, "notes didn't run it.");
      assert.deepStrictEqual(yield* before.source.list, { tools: [], problems: [] });
      assert.strictEqual(server.sessions.size, 0);

      const between = yield* turn;

      saved.set("NOTES_TOKEN", "sk-placeholder-two");
      const after = yield* turn;

      assert.strictEqual((yield* Effect.flip(between.add))._tag, "ToolFailed");
      assert.strictEqual(yield* after.add, "Added.");
    }).pipe(Effect.scoped, Effect.provide(withSecrets(saved)));
  }).pipe(Effect.scoped),
);

it.effect("lets a call go on when its server can't be listed again", () =>
  Effect.gen(function* () {
    const server = yield* serving();
    const answer = Promise.withResolvers<Response>();
    const arrived = Promise.withResolvers<StandInServer.Id>();

    server.answer = (_, id) => {
      arrived.resolve(id);

      return answer.promise;
    };

    const sources = yield* sourcesOf(line("notes", server.url));

    const tools = yield* Effect.map(
      Effect.forEach(sources, ({ list }) => list),
      Array.flatMap(({ tools }) => Array.take(tools, 1)),
    );

    yield* TestClock.adjust("10 minutes");
    server.status = 503;

    // It has the list read again too, which fails.
    const running = yield* Effect.forkChild(adding(sources, "one"));
    const id = yield* Effect.promise(() => arrived.promise);

    yield* Effect.repeat(givenBy(sources), { until: ([given]) => given !== 3 });

    answer.resolve(
      Response.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Late." }] } }),
    );

    assert.strictEqual(yield* Fiber.join(running), "Late.");

    // The model may still call a tool this turn offered.
    const down = Array.flatMap(sources, (source) =>
      Array.map(tools, (tool) => source.call(tool, {})),
    );

    assert.deepStrictEqual(
      Array.map(yield* Effect.forEach(down, Effect.flip), ({ _tag }) => _tag),
      ["ToolFailed"],
    );
  }).pipe(Effect.scoped, Effect.provide(withSecrets())),
);

/** The most a test of real programs takes: each one it starts can need a second on a busy machine. */
const toStart = 20_000;

it.effect(
  "starts a program again when its secret or its list calls for it, and says when it stopped",
  () => {
    const saved = new Map([
      ["NOTES_KEY", "sk-placeholder-one"],
      ["PATH", process.env["PATH"] ?? ""],
    ]);

    return Effect.gen(function* () {
      yield* adding(yield* sourcesOf(program), "one");
      saved.set("NOTES_KEY", "sk-placeholder-two");

      const again = yield* sourcesOf(program);

      // The notes are the program's own, so a new one has none.
      assert.strictEqual(yield* finding(again, "one"), "");

      yield* adding(again, "forget");
      yield* TestClock.adjust("10 minutes");
      yield* Effect.repeat(finding(again, "forget"), { until: (found) => found === "" });

      // The one that runs now is the one goodbots watches.
      assert.strictEqual(yield* adding(again, "crash"), "OutcomeUnknown");

      yield* Effect.repeat(givenBy(again), {
        until: ([given]) => given === "Its program stopped, and didn't say why.",
      });
    }).pipe(Effect.scoped, Effect.provide(withSecrets(saved)));
  },
  toStart,
);

it.effect(
  "waits longer each time a program ends soon after it lists its tools",
  () =>
    Effect.gen(function* () {
      const sources = yield* sourcesOf(program);
      const other: Connection = { ...program, id: ConnectionId.make("other") };

      const stopped = Effect.repeat(givenBy(sources), {
        until: ([given]) => given === "Its program stopped, and didn't say why.",
      });

      yield* adding(sources, "crash");
      yield* stopped;
      yield* TestClock.adjust("5 seconds");
      yield* Effect.repeat(givenBy(sources), { until: ([given]) => given === 3 });
      yield* adding(sources, "crash");
      yield* stopped;
      yield* TestClock.adjust("5 seconds");

      // Once another program has started, so would this one.
      const both = yield* sourcesOf(program, other);

      yield* givenBy(both);
      assert.deepStrictEqual(yield* givenBy(both), ["Its program stopped, and didn't say why.", 3]);

      yield* TestClock.adjust("5 seconds");
      yield* Effect.repeat(givenBy(sources), { until: ([given]) => given === 3 });
    }).pipe(Effect.scoped, Effect.provide(withSecrets(programSecrets()))),
  toStart,
);

it.effect(
  "starts another program when one says what is no message, though it lives on",
  () =>
    Effect.gen(function* () {
      const sources = yield* sourcesOf(program);

      yield* adding(sources, "chat");

      yield* Effect.repeat(Effect.andThen(TestClock.adjust("100 millis"), givenBy(sources)), {
        until: ([given]) =>
          given === "It answered, but not in a way goodbots can read as an MCP server.",
      });
      yield* TestClock.adjust("5 seconds");
      yield* Effect.repeat(givenBy(sources), { until: ([given]) => given === 3 });

      assert.strictEqual(yield* finding(sources, "chat"), "");
    }).pipe(Effect.scoped, Effect.provide(withSecrets(programSecrets()))),
  toStart,
);

it.effect(
  "uses your sign-in from when you give it, renews it, and leaves the service with it",
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* fileSystem.makeTempDirectoryScoped();

      yield* Effect.gen(function* () {
        const connections = yield* Connections.Service;
        const server = yield* serving({ signsIn: true });
        const service = yield* Effect.orDie(Effect.fromNullishOr(server.signIn));
        const notes = line("notes", server.url);
        const sources = yield* sourcesOf(notes);
        const before = yield* givenBy(sources);

        const { goTo, browser } = yield* connections.signIn(
          notes.id,
          Reach.cases.Web.make({ url: server.url, signsIn: SignsIn.cases.AsItAsks.make({}) }),
          "http://127.0.0.1:4321/connections/callback",
        );

        yield* connections.finishSignIn(service.answerTo(goTo, true) ?? "", browser);

        assert.isTrue(yield* connections.isSignedIn(notes));
        assert.deepStrictEqual(yield* givenBy(sources), [3]);

        // The service takes the old token no more: the call goes again with another, and runs once.
        service.access.clear();
        assert.strictEqual(yield* adding(sources, "one"), "Added.");
        assert.deepStrictEqual([server.notes, service.renewed], [["one"], 1]);

        server.answer = (_, id) =>
          Response.json({
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: `Got ${[...service.access].join(" ")}.` }] },
          });
        assert.strictEqual(yield* adding(sources, "two"), "Got [your sign-in].");

        // It takes no renewal either, which only a call finds out.
        service.access.clear();
        service.renewals.clear();
        assert.strictEqual(yield* adding(sources, "three"), "ToolFailed");
        assert.deepStrictEqual(yield* connections.states([notes]), [
          ConnectionState.cases.NeedsSignIn.make({ why: "ended" }),
        ]);

        yield* connections.signOut(notes.id);
        assert.isFalse(yield* connections.isSignedIn(notes));
        assert.deepStrictEqual(yield* givenBy(sources), before);
      }).pipe(Effect.scoped, Effect.provide(withSecrets(new Map(), folder)));
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
);

it.effect("signs in as an app of your own with its secret as it is saved then", () =>
  Effect.gen(function* () {
    const folder = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
    const saved = new Map<string, string>();

    yield* Effect.gen(function* () {
      const connections = yield* Connections.Service;
      const server = yield* serving({ signsIn: true });
      const service = yield* Effect.orDie(Effect.fromNullishOr(server.signIn));
      const { id } = line("notes", server.url);
      const returnTo = "http://127.0.0.1:4321/connections/callback";

      const start = connections.signIn(
        id,
        Reach.cases.Web.make({
          url: server.url,
          signsIn: SignsIn.cases.Client.make({
            id: "yours",
            secret: LineSecretName.make("NOTES_SECRET"),
          }),
        }),
        returnTo,
      );

      service.allow("yours", "sk-placeholder-not-a-key", returnTo, ["client_secret_basic"]);

      const { why } = yield* Effect.flip(start);

      assert.deepStrictEqual(
        why,
        NoSignIn.cases.Unsuitable.make({ what: "goodbots can't read its secret NOTES_SECRET" }),
      );

      saved.set("NOTES_SECRET", "sk-placeholder-not-a-key");
      const { goTo, browser } = yield* start;

      assert.strictEqual(
        yield* connections.finishSignIn(service.answerTo(goTo, true) ?? "", browser),
        id,
      );
    }).pipe(Effect.scoped, Effect.provide(withSecrets(saved, folder)));
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
);

it.effect("says that a service wants a sign-in once it refuses a call, though it still lists", () =>
  Effect.gen(function* () {
    const connections = yield* Connections.Service;
    const server = yield* serving({ signsIn: true });

    server.isListOpen = true;

    const notes = line("notes", server.url);
    const sources = yield* sourcesOf(notes);

    assert.deepStrictEqual(yield* givenBy(sources), [3]);
    assert.strictEqual(yield* adding(sources, "one"), "ToolFailed");

    // Read again, its list proves nothing.
    server.others.push({ name: "other", inputSchema: { type: "object" } });
    yield* TestClock.adjust("10 minutes");

    const [given] = yield* Effect.repeat(
      Effect.forEach(sources, ({ list }) => list),
      { until: ([given]) => given?.tools.length === 4 },
    );

    assert.strictEqual(given?.problems.length, 1);
    assert.deepStrictEqual(yield* connections.states([notes]), [
      ConnectionState.cases.NeedsSignIn.make({ why: "never" }),
    ]);
  }).pipe(Effect.scoped, Effect.provide(withSecrets(new Map()))),
);
