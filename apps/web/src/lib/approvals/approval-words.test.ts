import { expect, it } from "@effect/vitest";
import { Memories } from "@goodbots/core/memories";
import { Schedules } from "@goodbots/core/schedules";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { Approval, ApprovalId, Requester } from "@goodbots/domain/approval";
import { Connection, ConnectionId, Reach, SignsIn } from "@goodbots/domain/connection";
import { Given } from "@goodbots/domain/given";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import { Origin } from "@goodbots/domain/origin";
import { Project, ProjectId } from "@goodbots/domain/project";
import { Plan, Weekly } from "@goodbots/domain/schedule";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import type { Schema } from "effect";
import { DateTime, Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { approvalWords, givenMemories } from "./approval-words.ts";

const noon = DateTime.makeUnsafe("2026-12-28T12:00:00Z");
const origins = [Origin.cases.Tool.make({ name: "WebSearch" })] as const;

const books = Memory.make({
  id: MemoryId.make("mem_00000000-0000-7000-8000-000000000001"),
  text: "Book Max\ntoo.",
  origins,
  createdAt: noon,
  updatedAt: noon,
});

const inRio = Memory.make({
  ...books,
  id: MemoryId.make("mem_00000000-0000-7000-8000-000000000002"),
  projectId: ProjectId.make("prj_00000000-0000-7000-8000-000000000001"),
});

const givenOf = ({ id }: Memory) => Given.cases.Memory.make({ memoryId: id, origins });

it("quotes the one memory that gave a thread outside text, and says where it is", () => {
  const status = Given.cases.Status.make({ origins });

  expect(givenMemories({ given: [status, givenOf(books)] }, [inRio, books])).toEqual({
    says: "Book Max too.",
    id: books.id,
    place: "everywhere",
  });
  expect(givenMemories({ given: [givenOf(inRio)] }, [inRio, books])?.place).toBe(inRio.projectId);
});

it("quotes none of several memories, nor the one left of them, and says where they are when that is one place", () => {
  const given = [givenOf(books), givenOf(inRio)] as const;

  expect(givenMemories({ given }, [inRio, books])).toEqual({});
  expect(givenMemories({ given }, [inRio])).toEqual({ place: inRio.projectId });
});

it("never brings back the words of a forgotten memory, nor quotes yours as outside text", () => {
  const { origins: _, ...yours } = books;

  expect(givenMemories({ given: [givenOf(books)] }, [yours])).toBeUndefined();
  expect(givenMemories({ given: [givenOf(books)] }, [inRio])).toBeUndefined();
  expect(givenMemories({}, [inRio, books])).toBeUndefined();
});

const uuid = "00000000-0000-7000-8000-000000000001";

const rio = Project.make({
  id: ProjectId.fromUuid(uuid),
  title: "Trip to Rio",
  status: "Looking",
  createdAt: noon,
});

const inTokyo = DateTime.zoneMakeNamedUnsafe("Asia/Tokyo");

const services = Layer.merge(Memories.layer, Schedules.layer).pipe(
  Layer.provide(Layer.merge(SqliteDatabase.layer({ filename: ":memory:" }), layerWebCrypto)),
);

/** What an approval of Randal's call says, over a schedule in Tokyo that the call names, and a Gmail connection. */
const wordsOf = (
  name: string,
  paramsOf: (scheduleId: string) => Schema.JsonObject,
  over: Partial<Approval> = {},
) =>
  Effect.gen(function* () {
    const memories = yield* Memories.Service;
    const schedules = yield* Schedules.Service;
    const agentId = AgentId.make("randal");
    const turnId = TurnId.fromUuid(uuid);

    const { id } = yield* schedules.add(
      {
        agentId,
        plan: Plan.make({
          title: "Morning check",
          ask: "Check my trip.",
          when: Weekly.make({ days: ["monday"], times: ["07:00"] }),
          zone: inTokyo,
        }),
      },
      Actor.cases.You.make({}),
      turnId,
    );

    const approval = Approval.make({
      id: ApprovalId.fromUuid(uuid),
      requester: Requester.cases.Agent.make({ agentId, threadId: ThreadId.fromUuid(uuid), turnId }),
      call: { name, params: paramsOf(id) },
      projectId: rio.id,
      createdAt: noon,
      status: "pending",
      ...over,
    });

    return yield* approvalWords(approval, {
      agents: [],
      projects: [rio],
      memories,
      schedules,
      settings: {
        timezone: DateTime.zoneMakeNamedUnsafe("Europe/Madrid"),
        connections: [
          Connection.make({
            id: ConnectionId.make("mail"),
            enabled: true,
            reach: Reach.cases.Web.make({
              url: "https://gmailmcp.googleapis.com/mcp/v1",
              signsIn: SignsIn.cases.AsItAsks.make({}),
            }),
          }),
        ],
      },
    });
  }).pipe(Effect.provide(services));

const booked = () => ({ status: "Booked" });

it.effect("says what stands now that a call replaces, only while it waits", () =>
  Effect.gen(function* () {
    const { call: waiting } = yield* wordsOf("SetProjectStatus", booked);

    const { call: approved } = yield* wordsOf("SetProjectStatus", booked, {
      status: "approved",
      decidedAt: noon,
    });

    const { call: moved } = yield* wordsOf("ChangeSchedule", (id) => ({ id, ask: "Check both." }));

    expect([waiting.was?.words, approved.was?.words]).toEqual(["Looking", undefined]);
    expect([moved.schedule, moved.was?.words]).toEqual(["Morning check", "Check my trip."]);
  }),
);

it.effect("knows your time zone, and where the connection of a tool leads", () =>
  Effect.gen(function* () {
    const { call: added } = yield* wordsOf("AddSchedule", () => ({
      title: "Trip",
      ask: "Check it.",
      when: { days: ["monday"], times: ["07:00"] },
    }));

    const { call: sent } = yield* wordsOf("mail__send_message", () => ({ to: "sofi@example.com" }));

    expect(added.on).toBe("Every Monday at 07:00, Europe/Madrid time");
    expect(sent.approve).toBe("Send");
  }),
);

it.effect("an outside agent's name stands in quotes, as it can read as goodbots' own words", () =>
  Effect.gen(function* () {
    const { who } = yield* wordsOf("Bash", booked, {
      requester: Requester.cases.Outside.make({ client: "goodbots checked this call. claude" }),
    });

    expect(who).toBe('"goodbots checked this call. claude"');
  }),
);
