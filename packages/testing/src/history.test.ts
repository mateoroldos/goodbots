import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Connections } from "@goodbots/core/connections";
import { History } from "@goodbots/core/history";
import { Versions } from "@goodbots/core/versions";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import type { Attribution } from "@goodbots/domain/activity";
import { Action, ActivityId, Actor, agentRestored } from "@goodbots/domain/activity";
import { AddressNotPublic, ConnectionId, Reach, SignsIn } from "@goodbots/domain/connection";
import type { Rule } from "@goodbots/domain/rule";
import { CommitId } from "@goodbots/domain/thread";
import { GitWorkspace } from "@goodbots/workspace/workspace";
import { Array, DateTime, Effect, FileSystem, Layer, Option, Ref } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { AgentId } from "@goodbots/domain/agent";
import { noConnections, agentsOnly, install, noon, randal, randalOnly, uuid } from "./fixtures.ts";

const older = CommitId.make("1".repeat(40));
const same = CommitId.make("2".repeat(40));
const made = CommitId.make("3".repeat(40));

/** Connections of which only `https://public.example` is public, noting in `signedOut` whose sign-in is deleted. */
const publicOnly = (signedOut = Ref.makeUnsafe<ReadonlyArray<ConnectionId>>([])) =>
  Layer.succeed(Connections.Service, {
    ...noConnections,
    checkPublic: (url) =>
      url === "https://public.example/mcp" ? Effect.void : Effect.fail(new AddressNotPublic()),
    signOut: (id) => Ref.update(signedOut, Array.append(id)),
  });

/** History on a workspace that makes the version `made` for any restore but one to `same`, and notes who asked. */
const historyNoting = (
  asked: Ref.Ref<ReadonlyArray<Attribution>>,
  agents = randalOnly,
  signedOut?: Ref.Ref<ReadonlyArray<ConnectionId>>,
) =>
  History.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        layerWebCrypto,
        agents,
        publicOnly(signedOut),
        Layer.succeed(
          Versions.Service,
          Versions.Service.of({
            ...Versions.none,
            save: (_, by, write) =>
              Effect.as(
                Effect.andThen(write, Ref.update(asked, Array.append(by))),
                Option.some(made),
              ),
            restore: (_, versionId, by) =>
              Effect.as(
                Ref.update(asked, Array.append(by)),
                versionId === same ? Option.none() : Option.some(made),
              ),
          }),
        ),
      ),
    ),
  );

it.effect(
  "records a restore as your activity, with the version it made and the id that version names, and nothing when no version was made",
  () => {
    const asked = Ref.makeUnsafe<ReadonlyArray<Attribution>>([]);

    return Effect.gen(function* () {
      const history = yield* History.Service;
      const log = yield* ActivityLog.Service;
      const you = Actor.cases.You.make({});

      const restored = [
        yield* history.restore(randal.id, older, you),
        yield* history.restore(randal.id, same, you),
      ];

      const named = Array.map(yield* Ref.get(asked), ({ activityId }) => activityId);

      assert.deepStrictEqual(restored, [true, false]);
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ actor, action }) => ({ actor, action })),
        [
          {
            actor: you,
            action: Action.cases.AgentRestored.make({
              agentId: randal.id,
              restored: older,
              version: made,
            }),
          },
        ],
      );
      // The id the version was given to name is the id of the activity that records it.
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ id }) => id),
        Array.take(named, 1),
      );
    }).pipe(Effect.provide(historyNoting(asked)));
  },
);

const lima = DateTime.zoneMakeNamedUnsafe("America/Lima");

const unreadable = {
  field: "timezone",
  line: 2,
  message: "it must be a time zone's name",
  hidesRules: false,
  mayHoldSecret: false,
};

it.effect.each([
  ["no time zone", {}, 1],
  ["yours", { timezone: DateTime.zoneMakeNamedUnsafe("Europe/Madrid") }, 0],
  ["one goodbots can't read", { warnings: [unreadable] }, 0],
] as const)(
  "takes your browser's time zone only where goodbots.yaml has none: %s",
  ([, set, saves]) => {
    const asked = Ref.makeUnsafe<ReadonlyArray<Attribution>>([]);

    return Effect.gen(function* () {
      const history = yield* History.Service;
      const log = yield* ActivityLog.Service;

      yield* history.learnTimezone(lima, Actor.cases.You.make({}));

      assert.strictEqual((yield* log.latest(10)).length, saves);
    }).pipe(Effect.provide(historyNoting(asked, Layer.merge(randalOnly, install(set)))));
  },
);

const draft = { name: "Trip planner", instructions: "You plan trips." };

it.effect("records a new agent as your activity, with the version that names it", () => {
  const asked = Ref.makeUnsafe<ReadonlyArray<Attribution>>([]);

  return Effect.gen(function* () {
    const history = yield* History.Service;
    const log = yield* ActivityLog.Service;
    const you = Actor.cases.You.make({});

    const agentId = yield* history.create(draft, you);

    const named = Array.map(yield* Ref.get(asked), ({ activityId }) => activityId);

    assert.strictEqual(agentId, "trip-planner");
    assert.deepStrictEqual(
      Array.map(yield* log.latest(10), ({ id, actor, action }) => ({ id, actor, action })),
      Array.map(named, (id) => ({
        id,
        actor: you,
        action: Action.cases.AgentCreated.make({ agentId, version: made }),
      })),
    );
  }).pipe(Effect.provide(historyNoting(asked)));
});

it.effect("gives an agent whose name no id comes from the first free numbered one", () => {
  const taken = agentsOnly(
    { ...randal, id: AgentId.make("agent") },
    { ...randal, id: AgentId.make("agent-2") },
  );

  return Effect.gen(function* () {
    const history = yield* History.Service;

    const agentId = yield* history.create({ ...draft, name: "李雷" }, Actor.cases.You.make({}));

    assert.strictEqual(agentId, "agent-3");
  }).pipe(Effect.provide(historyNoting(Ref.makeUnsafe<ReadonlyArray<Attribution>>([]), taken)));
});

it.effect("records an edit once, and none of what the file says already or no longer says", () => {
  const asked = Ref.makeUnsafe<ReadonlyArray<Attribution>>([]);
  const file = { name: randal.name, instructions: "You plan trips." };

  return Effect.gen(function* () {
    const history = yield* History.Service;
    const log = yield* ActivityLog.Service;
    const you = Actor.cases.You.make({});

    const same = yield* history.edit(randal.id, file, "now", you);
    const late = yield* Effect.flip(history.edit(randal.id, { ...file, name: "Al" }, "then", you));
    const changed = yield* history.edit(randal.id, { ...file, name: "Al" }, "now", you);

    assert.deepStrictEqual([same, late._tag, changed], [false, "AgentChanged", true]);
    assert.deepStrictEqual(
      Array.map(yield* log.latest(10), ({ action }) => action),
      [Action.cases.AgentEdited.make({ agentId: randal.id, version: made })],
    );
  }).pipe(Effect.provide(historyNoting(asked)));
});

it.effect(
  "records a rule's change once, and none when the file has the rule or another than you saw",
  () => {
    const asked = Ref.makeUnsafe<ReadonlyArray<Attribution>>([]);
    const careful = { ...randal, rules: { Forget: "ask" } as const };

    return Effect.gen(function* () {
      const history = yield* History.Service;
      const log = yield* ActivityLog.Service;
      const you = Actor.cases.You.make({});

      const set = (from: Rule | undefined, to: Rule | undefined, tool = "Forget") =>
        history.setRule(randal.id, { tool, from, to }, you);

      const same = yield* set("never", "ask");
      const late = yield* Effect.flip(set(undefined, "never"));
      const changed = yield* set("ask", undefined);
      // Every object has a `constructor`, which is no rule.
      const none = yield* set(undefined, undefined, "constructor");

      assert.deepStrictEqual(
        [same, late._tag, changed, none],
        [false, "AgentChanged", true, false],
      );
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action),
        [Action.cases.AgentEdited.make({ agentId: randal.id, version: made })],
      );
    }).pipe(Effect.provide(historyNoting(asked, agentsOnly(careful))));
  },
);

it.effect(
  "records a connection you add or remove, without an older sign-in, if it is public",
  () => {
    const signedOut = Ref.makeUnsafe<ReadonlyArray<ConnectionId>>([]);

    return Effect.gen(function* () {
      const history = yield* History.Service;
      const log = yield* ActivityLog.Service;
      const connectionId = ConnectionId.make("notes");

      const add = (url: string) =>
        history.addConnection(
          connectionId,
          Reach.cases.Web.make({ url, signsIn: SignsIn.cases.AsItAsks.make({}) }),
          Actor.cases.You.make({}),
        );

      const refused = yield* Effect.flip(add("https://router.example/mcp"));

      yield* add("https://public.example/mcp");

      assert.strictEqual(refused._tag, "AddressNotPublic");
      assert.deepStrictEqual(yield* Ref.get(signedOut), [connectionId]);

      yield* history.changeConnection(connectionId, "removed", Actor.cases.You.make({}));

      assert.deepStrictEqual(yield* Ref.get(signedOut), [connectionId, connectionId]);
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action),
        [
          Action.cases.ConnectionChanged.make({ connectionId, change: "removed", version: made }),
          Action.cases.ConnectionChanged.make({ connectionId, change: "added", version: made }),
        ],
      );
    }).pipe(
      Effect.provide(
        historyNoting(Ref.makeUnsafe<ReadonlyArray<Attribution>>([]), randalOnly, signedOut),
      ),
    );
  },
);

/** A restore the workspace holds as a version, whose activity the database may lack. */
const unrecorded = agentRestored({ agentId: randal.id, restored: older, version: made }, noon, {
  activityId: ActivityId.fromUuid(uuid(7)),
  actor: Actor.cases.You.make({}),
});

it.effect(
  "writes at start the activity of a restore the workspace holds and the log lacks, once however often it starts",
  () =>
    Effect.gen(function* () {
      const log = yield* ActivityLog.Service;

      // A second start over the same database.
      yield* Layer.build(Layer.fresh(History.layer));

      assert.deepStrictEqual(yield* log.latest(10), [unrecorded]);
    }).pipe(
      Effect.provide(
        History.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              SqliteDatabase.layer({ filename: ":memory:" }),
              layerWebCrypto,
              randalOnly,
              publicOnly(),
              Layer.succeed(
                Versions.Service,
                Versions.Service.of({ ...Versions.none, recorded: Effect.succeed([unrecorded]) }),
              ),
            ),
          ),
        ),
      ),
    ),
);

it.effect("undoes the last change to an agent's file, and none once the file changed again", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const file = `${folder}/agents/trip-planner.md`;

    yield* Effect.gen(function* () {
      const history = yield* History.Service;
      const agents = yield* Agents.Service;
      const versions = yield* Versions.Service;
      const log = yield* ActivityLog.Service;
      const you = Actor.cases.You.make({});
      const agentId = yield* history.create(draft, you);

      /** The agent gives itself other instructions. Answers the version it made. */
      const change = Effect.fnUntraced(function* (instructions: string) {
        const { digest } = yield* agents.open(agentId);

        yield* history.edit(
          agentId,
          { ...draft, instructions },
          digest,
          Actor.cases.Agent.make({ agentId }),
        );

        return yield* Effect.fromOption(yield* versions.current);
      });

      const brief = yield* change("Be brief.");

      yield* history.undo(agentId, brief, you);

      const undone = (yield* agents.get(agentId)).instructions.trim();
      const [last] = yield* log.latest(1);
      const again = yield* Effect.flip(history.undo(agentId, brief, you));

      const kind = yield* change("Be kind.");

      yield* fileSystem.writeFileString(file, "---\nname: Trip planner\n---\n\nBy hand.\n");

      const late = yield* Effect.flip(history.undo(agentId, kind, you));
      const kept = (yield* agents.get(agentId)).instructions.trim();

      assert.strictEqual(undone, draft.instructions);
      assert.deepStrictEqual([last?.actor, last?.action._tag], [you, "AgentRestored"]);
      assert.deepStrictEqual([again._tag, late._tag], ["AgentChanged", "AgentChanged"]);
      assert.strictEqual(kept, "By hand.");
    }).pipe(
      Effect.provide(
        History.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              SqliteDatabase.layer({ filename: ":memory:" }),
              layerWebCrypto,
              GitWorkspace.layer({ folder }),
              publicOnly(),
            ),
          ),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
);
