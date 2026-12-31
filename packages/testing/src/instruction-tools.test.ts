import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { Connections } from "@goodbots/core/connections";
import { History } from "@goodbots/core/history";
import { InstructionTools } from "@goodbots/core/instruction-tools";
import { Steps } from "@goodbots/core/steps";
import { Versions } from "@goodbots/core/versions";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { GitWorkspace } from "@goodbots/workspace/workspace";
import { Effect, FileSystem, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { noConnections, noon, randal, threadOf, uuid } from "./fixtures.ts";

const instructions = "You plan trips.\n\n- Cheapest first.\n- Be brief.";

const wrote = "Add to your instructions that the fastest option\ncomes first.";

const change = {
  replace: "Cheapest first.",
  with: "Fastest first.",
  because: "add to your instructions that the fastest option comes first",
};

const historyOff = Layer.succeed(Versions.Service, Versions.Service.of(Versions.none));

/** Services on a workspace in git, in a folder of its own, with an agent told to plan trips. */
const withPlanner = <A, E, R>(
  test: (agentId: AgentId) => Effect.Effect<A, E, R>,
  versions: Layer.Layer<never> | typeof historyOff = Layer.empty,
) =>
  Effect.gen(function* () {
    const folder = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();

    return yield* Effect.gen(function* () {
      const agentId = yield* (yield* History.Service).create(
        { name: "Trip planner", instructions },
        Actor.cases.You.make({}),
      );

      return yield* test(agentId);
    }).pipe(
      Effect.provide(
        History.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              SqliteDatabase.layer({ filename: ":memory:" }),
              layerWebCrypto,
              GitWorkspace.layer({ folder }),
              Layer.succeed(Connections.Service, noConnections),
            ).pipe(Layer.merge(versions)),
          ),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer));

/** Calls the tool in a new thread of `agentId`, and answers what came back and the instructions after it. */
const callIn = Effect.fnUntraced(function* (
  agentId: AgentId,
  params: typeof change,
  page?: string,
) {
  const thread = yield* threadOf(1, { agentId, wrote, ...(page !== undefined && { page }) });

  const answer = yield* InstructionTools.toolkit({
    rules: undefined,
    install: {},
    outside: false,
  }).pipe(
    Effect.flatMap((toolkit) =>
      Steps.callWith(toolkit)({ id: "call", name: "ChangeInstructions", params }),
    ),
    Effect.provide(InstructionTools.handlers(thread)),
  );

  const after = (yield* (yield* Agents.Service).get(agentId)).instructions.trim();

  return { answer, after };
});

it.effect("an agent changes its instructions as you asked, as a version of its own", () =>
  withPlanner((agentId) =>
    Effect.gen(function* () {
      const { answer, after } = yield* callIn(agentId, change);

      const [made] = (yield* (yield* Versions.Service).of(agentId)).versions;
      const [last] = yield* (yield* ActivityLog.Service).latest(1, "AgentEdited");

      assert.strictEqual(after, "You plan trips.\n\n- Fastest first.\n- Be brief.");
      assert.isFalse(answer.isFailure);
      assert.propertyVal(answer.result, "version", made?.id);
      assert.deepStrictEqual(last?.actor, Actor.cases.Agent.make({ agentId }));
    }),
  ),
);

it.effect.each([
  { when: "you didn't write the words it quotes", params: { because: "Be faster" }, says: "Quote" },
  {
    when: "the lines to replace aren't there",
    params: { replace: "Dearest first." },
    says: "exactly once",
  },
  {
    when: "its instructions say so already",
    params: { with: "Cheapest first." },
    says: "already",
  },
  { when: "the thread read outside text", page: "Any page", says: "outside goodbots" },
  { when: "no version can be saved", versions: historyOff, says: "couldn't be undone" },
])("changes nothing when $when", ({ params, page, versions, says }) =>
  withPlanner(
    (agentId) =>
      Effect.gen(function* () {
        const { answer, after } = yield* callIn(agentId, { ...change, ...params }, page);

        assert.strictEqual(after, instructions);
        assert.isTrue(answer.isFailure);
        assert.include(JSON.stringify(answer.result), says);
      }),
    versions,
  ),
);

it.each([
  ["your message in English", "You", "Change your Instructions: be brief", true],
  ["in Spanish", "You", "CAMBIA TUS INSTRUCCIONES", true],
  ["in German", "You", "Ändere deine Instruktionen", true],
  ["in Italian", "You", "Cambia le tue istruzioni", true],
  ["a wish of yours", "You", "From now on, be brief", false],
  ["what an agent wrote", "Agent", "I follow my instructions", false],
  ["what a schedule asks", "Schedule", "Change your instructions", false],
] as const)("%s asks for the tool or not", (_, author, text, isAsked) => {
  const authors = {
    You: Author.cases.You.make({}),
    Schedule: Author.cases.Schedule.make({}),
    Agent: Author.cases.Agent.make({ agentId: randal.id }),
  };

  const message = Message.make({
    id: MessageId.fromUuid(uuid(1)),
    threadId: ThreadId.fromUuid(uuid(1)),
    turnId: TurnId.fromUuid(uuid(1)),
    author: authors[author],
    parts: [{ type: "text", text }],
    createdAt: noon,
  });

  assert.strictEqual(InstructionTools.isAsked([message]), isAsked);
});
