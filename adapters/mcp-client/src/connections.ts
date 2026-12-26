import { Connections } from "@goodbots/core/connections";
import { SavedSecret } from "@goodbots/core/saved-secret";
import { ToolSource } from "@goodbots/core/tool-source";
import type { Connection, ConnectionId, WebReach } from "@goodbots/domain/connection";
import {
  ConnectionState,
  Disconnected,
  problemOf,
  Reach,
  SignsIn,
} from "@goodbots/domain/connection";
import type { ToolCallPart } from "@goodbots/domain/message";
import type { SecretFault, SecretName } from "@goodbots/domain/secret";
import type { Settings } from "@goodbots/domain/settings";
import type { Redacted, Result } from "effect";
import {
  Array,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  RcMap,
  Path,
  RcRef,
  Record,
  Schedule,
  Stream,
  SubscriptionRef,
} from "effect";
import { FetchHttpClient } from "effect/http";
import { SignInHttp } from "./sign-in-http.ts";
import { Client } from "./client.ts";
import { SavedSignIns } from "./saved-sign-ins.ts";
import { Reaching } from "./reaching.ts";

/** How long a list is offered before it is read again. */
const fresh = "10 minutes";

/** A connection, by which its server is kept: another address, command or secret is another server. */
interface ServerKey {
  readonly id: ConnectionId;
  readonly reach: Reach;
  /** Each secret it names as it is now, so one you save is tried at once, or why there is none. */
  readonly secrets: Readonly<Record<string, Result.Result<Redacted.Redacted, SecretFault>>>;
}

/** What goodbots has of a server. */
type State = Data.TaggedEnum<{
  Connecting: Record<never, never>;
  /** `lacks` is the sign-in a call was refused for, though the service lists its tools without it. */
  Connected: Client.Listed & { readonly lacks: Option.Option<Disconnected> };
  Failing: { readonly why: Disconnected };
}>;

const State = Data.taggedEnum<State>();

/** What there is once goodbots has tried. */
type Settled = Exclude<State, { readonly _tag: "Connecting" }>;

/** How long goodbots waits between tries: a token refused over and over can lock you out. */
const pauses = Schedule.min([Schedule.exponential("5 seconds"), Schedule.spaced("5 minutes")]);

/**
 * Keeps one server connected and its tools listed for as long as its scope is open, so a turn reads them from memory:
 * some take 15 seconds to answer. A list is replaced only by a newer one, or by what went wrong.
 * `tries` counts each time it tried.
 */
const kept = Effect.fnUntraced(function* (
  { id, reach, secrets }: ServerKey,
  signInAt: (url: string) => SavedSignIns.Tokens,
  folders: Client.Folders,
  tries: SubscriptionRef.SubscriptionRef<number>,
) {
  const state = yield* SubscriptionRef.make<State>(State.Connecting());

  const settle = (next: Settled) =>
    Effect.andThen(
      SubscriptionRef.set(state, next),
      SubscriptionRef.update(tries, (count) => count + 1),
    );

  // Once invalidated, it closes when the last call that uses it is done.
  const connected = yield* RcRef.make({
    acquire: Effect.all(Record.map(secrets, Effect.fromResult)).pipe(
      Effect.mapError((fault) => Disconnected.cases.NeedsSecret.make(fault)),
      Effect.flatMap((secrets) => Client.connect(id, reach, secrets, folders, signInAt)),
    ),
    idleTimeToLive: Duration.infinity,
  });

  let lacks = Option.none<Disconnected>();

  const read = RcRef.get(connected).pipe(
    Effect.flatMap(({ list }) => list),
    Effect.flatMap((listed) => settle(State.Connected({ ...listed, lacks }))),
    Effect.scoped,
    Effect.catchDefect((defect) =>
      Effect.andThen(
        Effect.logError(`${id} broke`, defect),
        Effect.fail(Disconnected.cases.Broke.make({})),
      ),
    ),
    Effect.tapError(() => RcRef.invalidate(connected)),
  );

  const failing = (why: Disconnected) => settle(State.Failing({ why }));

  const gone = RcRef.get(connected).pipe(
    Effect.flatMap((server) => server.gone),
    Effect.scoped,
    Effect.tapError(() => RcRef.invalidate(connected)),
  );

  const readAgain = Effect.sleep(fresh).pipe(
    Effect.andThen(read),
    // The server may only have forgotten goodbots.
    Effect.catch(() => read),
  );

  let hasHeld = false;

  const heldAgain = Effect.andThen(
    readAgain,
    Effect.sync(() => {
      hasHeld = true;
    }),
  );

  /** Works until it fails. Only one that held until its next list has the pauses start over. */
  const working = Effect.sync(() => {
    hasHeld = false;
  }).pipe(
    Effect.andThen(read),
    Effect.andThen(Effect.forever(Effect.raceFirst(heldAgain, gone))),
    Effect.tapError(failing),
    Effect.catch((error) => (hasHeld ? Effect.sleep("5 seconds") : Effect.fail(error))),
  );

  yield* working.pipe(Effect.retry(pauses), Effect.forever, Effect.forkScoped);

  /** What there is for a turn, once goodbots has tried. */
  const settled = SubscriptionRef.changes(state).pipe(
    Stream.filter((now): now is Settled => !State.$is("Connecting")(now)),
    Stream.runHead,
    Effect.flatMap(Effect.fromOption),
    Effect.orDie,
  );

  let hasBeenWaitedFor = false;

  /** What there is for a turn. Only the first ones wait for a slow server, up to core's limit. */
  const given = Effect.suspend(() =>
    hasBeenWaitedFor
      ? SubscriptionRef.get(state)
      : Effect.onInterrupt(settled, () =>
          Effect.sync(() => {
            hasBeenWaitedFor = true;
          }),
        ),
  );

  /** Has the page and the next turns say that a call wanted a sign-in, until there is another. */
  const missSignIn = Effect.fnUntraced(function* (why: Disconnected) {
    const now = yield* SubscriptionRef.get(state);

    lacks = Option.some(why);

    if (State.$is("Connected")(now)) {
      yield* settle({ ...now, lacks });
    }
  });

  const call = Effect.fnUntraced(function* (name: string, params: ToolCallPart["params"]) {
    const state = yield* settled;

    if (State.$is("Failing")(state)) {
      return yield* Client.didNotRun(id, state.why, folders.secrets);
    }

    const tool = Array.findFirst(state.tools, (tool) => tool.name === name);

    if (Option.isNone(tool)) {
      return yield* new ToolSource.ToolFailed({
        message: "",
        note: `${id} no longer has this tool.`,
      });
    }

    const run = RcRef.get(connected).pipe(
      Effect.mapError((why) => Client.didNotRun(id, why, folders.secrets)),
      Effect.flatMap((server) => server.call(tool.value, params)),
      Effect.scoped,
    );

    return yield* run.pipe(
      // Sent once more: the server refused it before it ran.
      Effect.catchTag("Client.SessionEnded", () =>
        Effect.andThen(RcRef.invalidate(connected), run),
      ),
      Effect.catchTag("Client.SessionEnded", () =>
        Effect.fail(Client.didNotRun(id, Disconnected.cases.NoAnswer.make({}), folders.secrets)),
      ),
      Effect.catchTag("Client.SignInNeeded", ({ why }) =>
        Effect.andThen(missSignIn(why), Effect.fail(Client.didNotRun(id, why, folders.secrets))),
      ),
    );
  });

  return { state: SubscriptionRef.get(state), given, call };
});

/** The names of the secrets a server at `reach` is given. */
const secretsAt = (reach: Reach) =>
  Reach.match(reach, {
    Web: ({ signsIn }) =>
      SignsIn.match(signsIn, {
        AsItAsks: () => [],
        Token: ({ name }) => [name],
        Client: ({ secret }) => Array.fromNullishOr(secret),
      }),
    Program: ({ env }) => env,
  });

/** The connections of the install as sources of tools, each with a server of its own, so none holds up another. */
const make = Effect.fnUntraced(function* (folders: Client.Folders) {
  const config = yield* ConfigProvider.ConfigProvider;
  const scope = yield* Effect.scope;
  const tries = yield* SubscriptionRef.make(0);
  const path = yield* Path.Path;
  const signIns = yield* SavedSignIns.make(path.join(folders.secrets, "connections"));

  // Kept while its line is in the file.
  const servers = yield* RcMap.make({
    lookup: (key: ServerKey) => kept(key, (url) => signIns.tokensOf(key.id, url), folders, tries),
    idleTimeToLive: Duration.infinity,
  });

  /** The keys of the lines that were read last. */
  let inFile: ReadonlyArray<ServerKey> = [];

  /** Whether `key` still stands as it did when a turn took it. If not its server was left, and no call has it back. */
  const isInFile = (key: ServerKey) => Array.contains(inFile, key);

  const listOf = (key: ServerKey) =>
    RcMap.get(servers, key).pipe(
      Effect.flatMap(({ given }) => given),
      Effect.map(
        State.$match({
          Connecting: (): ToolSource.Given => ({
            tools: [],
            problems: [{ why: "goodbots is still connecting to it." }],
          }),
          Connected: ({ tools, unreadable, lacks }) => ({
            tools,
            problems: [
              ...Array.map(Option.toArray(lacks), (why) => problemOf(why, folders.secrets)),
              ...(unreadable.length > 0
                ? [
                    {
                      why: `Left out: ${ToolSource.firstOf(unreadable)}. goodbots can't read what each says it takes.`,
                    },
                  ]
                : []),
            ],
          }),
          Failing: ({ why }) => ({
            tools: [],
            problems: [problemOf(why, folders.secrets)],
          }),
        }),
      ),
      Effect.scoped,
    );

  const sourceOf = (key: ServerKey): ToolSource.Interface => ({
    name: key.id,
    list: Effect.suspend(() =>
      isInFile(key) ? listOf(key) : Effect.succeed({ tools: [], problems: [] }),
    ),
    call: Effect.fnUntraced(function* ({ name }, params) {
      if (!isInFile(key)) {
        return yield* new ToolSource.ToolFailed({
          message: "",
          note: `${key.id} didn't run it. It was turned off, removed or changed after this turn began.`,
        });
      }

      const { call } = yield* RcMap.get(servers, key);

      return yield* call(name, params);
    }, Effect.scoped),
  });

  /** The secret saved under `name` as it is now. */
  const secretNamed = (name: SecretName) =>
    Effect.provideService(SavedSecret.named(name), ConfigProvider.ConfigProvider, config);

  /** The app of yours that `reach` names, with its secret, for a service to know goodbots as. */
  const ownClient = Effect.fnUntraced(function* ({ signsIn }: WebReach) {
    if (!SignsIn.guards.Client(signsIn)) {
      return Option.none();
    }

    const { id, secret: name } = signsIn;

    if (name === undefined) {
      return Option.some({ id });
    }

    const secret = yield* Effect.mapError(secretNamed(name), () =>
      SignInHttp.unsuitable(`goodbots can't read its secret ${name}`),
    );

    return Option.some({ id, secret });
  });

  const keyOf = Effect.fnUntraced(function* ({ id, reach }: Connection) {
    const secrets = yield* Effect.all(
      Record.fromIterableWith(secretsAt(reach), (name) => [name, Effect.result(secretNamed(name))]),
    );

    return { id, reach, secrets } satisfies ServerKey;
  });

  /** The key of each of `connections` that is on. The server of any other line is left. */
  const keysOf = Effect.fnUntraced(function* (connections: ReadonlyArray<Connection>) {
    const used = Array.filter(connections, ({ enabled }) => enabled);
    const keys = yield* Effect.forEach(used, keyOf);

    inFile = keys;

    const dropped = Array.difference(Array.fromIterable(yield* RcMap.keys(servers)), keys);

    // Not waited for: a server that stopped answering takes seconds to leave.
    yield* Effect.forEach(dropped, (key) => Effect.forkIn(RcMap.invalidate(servers, key), scope));

    return keys;
  });

  const sources = ({ connections }: Settings) =>
    Effect.map(keysOf(connections), Array.map(sourceOf));

  const states = Effect.fnUntraced(function* (connections: ReadonlyArray<Connection>) {
    const keys = yield* keysOf(connections);

    return yield* Effect.forEach(connections, ({ id }) =>
      Option.match(
        Array.findFirst(keys, (key) => key.id === id),
        {
          onNone: () => Effect.succeed<ConnectionState>(ConnectionState.cases.Off.make({})),
          onSome: (key) =>
            RcMap.get(servers, key).pipe(
              Effect.flatMap(({ state }) => state),
              Effect.map(
                State.$match({
                  Connecting: (): ConnectionState => ConnectionState.cases.Connecting.make({}),
                  Connected: ({ lacks }) =>
                    Option.getOrElse(lacks, () => ConnectionState.cases.Connected.make({})),
                  Failing: ({ why }) => why,
                }),
              ),
              Effect.scoped,
            ),
        },
      ),
    );
  });

  /** Has the server of `id` connect again at its next use, with the sign-in as it is then. */
  const tryNow = Effect.fnUntraced(function* (id: ConnectionId) {
    const keys = Array.filter(
      Array.fromIterable(yield* RcMap.keys(servers)),
      (key) => key.id === id,
    );

    yield* Effect.forEach(keys, (key) => RcMap.invalidate(servers, key));
    yield* SubscriptionRef.update(tries, (count) => count + 1);
  });

  return Context.make(ToolSource.Sources, sources).pipe(
    Context.add(
      Connections.Service,
      Connections.Service.of({
        states,
        isSignedIn: ({ id, reach }) =>
          Reach.match(reach, {
            Web: ({ url }) => signIns.isSignedIn(id, url),
            Program: () => Effect.succeed(false),
          }),
        signIn: (id, reach, returnTo) =>
          Effect.flatMap(ownClient(reach), (own) => signIns.start(id, reach.url, returnTo, own)),
        finishSignIn: (answer, browser) => Effect.tap(signIns.finish(answer, browser), tryNow),
        signOut: (id) => Effect.andThen(signIns.forget(id), tryNow(id)),
        checkPublic: Reaching.checkPublic,
        tryNow,
        follow: SubscriptionRef.changes(tries),
      }),
    ),
  );
});

const absolute = Effect.fnUntraced(function* (options: Config.Wrap<Client.Folders>) {
  const path = yield* Path.Path;
  const { workspace, secrets } = yield* Config.unwrap(options);

  return { workspace: path.resolve(workspace), secrets: path.resolve(secrets) };
});

/** The connections and their tools, with their options read from config. */
export const layerConfig = (options: {
  readonly workspace: Config.Config<string>;
  readonly secrets: Config.Config<string>;
}) =>
  Layer.effectContext(Effect.flatMap(absolute(options), make)).pipe(
    Layer.provide(FetchHttpClient.layer),
  );

export * as McpConnections from "./connections.ts";
