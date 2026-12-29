import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Approvals } from "@goodbots/core/approvals";
import { ProjectStore } from "@goodbots/core/project-store";
import { Projects } from "@goodbots/core/projects";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, ActivityId, Actor } from "@goodbots/domain/activity";
import type { Approval, Decision } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import { McpApprovalTools } from "@goodbots/mcp-server/mcp-approval-tools";
import { McpProjectTools } from "@goodbots/mcp-server/mcp-project-tools";
import { Origin } from "@goodbots/domain/origin";
import { Project, ProjectId } from "@goodbots/domain/project";
import { Array, Effect, Fiber, Layer, Option, Queue, Schema } from "effect";
import { McpProtocol, McpTest } from "effect/ai";
import type { McpSchema } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import { approvals, noon, uuid } from "./fixtures.ts";

/** Claude Code, connected to goodbots' MCP tools. */
const claudeCode = McpTest.makeClient(McpApprovalTools.layer, {
  protocols: [McpProtocol.v2025_11_25],
  clientInfo: { name: "claude-code", version: "2.1.0" },
});

/** The approval it asked for, once stored. */
const asked = Effect.gen(function* () {
  const service = yield* Approvals.Service;

  const first = yield* service.pending.pipe(
    Effect.map(Array.head),
    Effect.repeat({ until: Option.isSome }),
  );

  return yield* Effect.fromOption(first);
});

/** What a tool call answered: the approval's status, as the agent reads it. */
const statusOf = (result: McpSchema.CallToolResult) =>
  Schema.decodeUnknownEffect(Schema.Struct({ status: Schema.String }))(
    result.structuredContent,
  ).pipe(Effect.map(({ status }) => status));

const decide = (approval: Approval, decision: Decision) =>
  Effect.flatMap(Approvals.Service, (service) =>
    service.decide(approval.id, decision, Actor.cases.You.make({})),
  );

it.effect(
  "lets an outside agent ask over MCP and answers once you decide, telling it the call is alive for as long as it waits",
  () =>
    Effect.gen(function* () {
      const client = yield* claudeCode;

      const call = yield* client
        .callTool({
          name: "request_approval",
          arguments: { call: { name: "Bash", params: { command: "git push" }, callId: "toolu_1" } },
          _meta: { progressToken: "push" },
        })
        .pipe(Effect.forkChild);

      const approval = yield* asked;

      yield* TestClock.adjust("5 seconds");

      const progress = yield* Queue.take(client.notifications);

      // Hearing progress, it waits past a silent call's patience.
      yield* TestClock.adjust("1 minute");

      const waiting = call.pollUnsafe();

      yield* decide(approval, "approved");

      const result = yield* Fiber.join(call);

      assert.deepStrictEqual(
        approval.requester,
        Requester.cases.Outside.make({ client: "claude-code" }),
      );
      assert.strictEqual(progress.method, "notifications/progress");
      assert.isUndefined(waiting);
      assert.deepStrictEqual([result.isError, yield* statusOf(result)], [false, "approved"]);
    }).pipe(Effect.scoped, Effect.provide(approvals)),
);

it.effect(
  "answers pending within a minute to a call that hears nothing, and waits again on the same approval",
  () =>
    Effect.gen(function* () {
      const client = yield* claudeCode;

      const first = yield* client
        .callTool({ name: "request_approval", arguments: { call: { name: "Bash", params: {} } } })
        .pipe(Effect.forkChild);

      const approval = yield* asked;

      yield* TestClock.adjust("49 seconds");

      const waiting = first.pollUnsafe();

      yield* TestClock.adjust("1 second");

      const pending = yield* Fiber.join(first);

      const again = yield* client
        .callTool({ name: "wait_for_approval", arguments: { approvalId: approval.id } })
        .pipe(Effect.forkChild);

      yield* decide(approval, "denied");

      const denied = yield* Fiber.join(again);

      assert.isUndefined(waiting);
      assert.strictEqual(yield* statusOf(pending), "pending");
      assert.strictEqual(yield* statusOf(denied), "denied");
    }).pipe(Effect.scoped, Effect.provide(approvals)),
);

/** `levels` lists, one inside the other. */
const nested = (levels: number) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(
    `${"[".repeat(levels)}1${"]".repeat(levels)}`,
  );

it.effect.each([
  { what: "nested too deep", params: nested(20_000), says: "deeper than 16 levels" },
  { what: "nested one level too deep", params: nested(17), says: "deeper than 16 levels" },
  { what: "too long", params: { text: "a".repeat(100_000) }, says: "the most is 100000" },
])("refuses params $what, says why, and stores nothing", ({ params, says }) =>
  Effect.gen(function* () {
    const client = yield* claudeCode;

    const answer = yield* client
      .callTool({ name: "request_approval", arguments: { call: { name: "Bash", params } } })
      .pipe(
        Effect.match({ onFailure: String, onSuccess: ({ content }) => JSON.stringify(content) }),
      );

    assert.include(answer, says);
    assert.deepStrictEqual(
      yield* Effect.flatMap(Approvals.Service, (service) => service.pending),
      [],
    );
  }).pipe(Effect.scoped, Effect.provide(approvals)),
);

it.effect("asks for params as deep as they may be", () =>
  Effect.gen(function* () {
    const client = yield* claudeCode;

    yield* client
      .callTool({
        name: "request_approval",
        arguments: { call: { name: "Bash", params: nested(16) } },
      })
      .pipe(Effect.forkChild);

    assert.deepStrictEqual((yield* asked).call.params, nested(16));
  }).pipe(Effect.scoped, Effect.provide(approvals)),
);

it.effect.each<[string, string, string]>([
  ["calls one with a blank name unknown", "  ", "unknown"],
  ["cuts a long name short", "claude ".repeat(200), `${"claude ".repeat(9)}c…`],
])("an outside agent goes by the name it gives: %s", ([, name, client]) =>
  Effect.gen(function* () {
    const agent = yield* McpTest.makeClient(McpApprovalTools.layer, {
      protocols: [McpProtocol.v2025_11_25],
      clientInfo: { name, version: "1.0.0" },
    });

    yield* agent
      .callTool({ name: "request_approval", arguments: { call: { name: "Bash", params: {} } } })
      .pipe(Effect.forkChild);

    const approval = yield* asked;

    assert.deepStrictEqual(approval.requester, Requester.cases.Outside.make({ client }));
  }).pipe(Effect.scoped, Effect.provide(approvals)),
);

it.effect(
  "lets an outside agent list your projects and set where one stands, recorded as its activity",
  () =>
    Effect.gen(function* () {
      const store = yield* ProjectStore.Service;
      const log = yield* ActivityLog.Service;

      const rio = Project.make({
        id: ProjectId.fromUuid(uuid(1)),
        title: "Trip to Rio",
        status: "Flights booked for two of three.",
        createdAt: noon,
      });

      yield* store.add(rio, {
        activityId: ActivityId.fromUuid(uuid(2)),
        actor: Actor.cases.You.make({}),
      });

      const client = yield* McpTest.makeClient(McpProjectTools.layer, {
        protocols: [McpProtocol.v2025_11_25],
        clientInfo: { name: "claude-code", version: "2.1.0" },
      });

      const listed = yield* client.callTool({ name: "list_projects", arguments: {} });

      const set = yield* client.callTool({
        name: "set_project_status",
        arguments: { projectId: rio.id, status: "All three booked." },
      });

      const missing = yield* client.callTool({
        name: "set_project_status",
        arguments: { projectId: ProjectId.fromUuid(uuid(9)), status: "Done." },
      });

      const statusSet = Array.filter(yield* log.latest(10), ({ action }) =>
        Action.guards.ProjectStatusSet(action),
      );

      assert.deepStrictEqual(listed.structuredContent, {
        projects: [
          { id: rio.id, title: "Trip to Rio", status: "Flights booked for two of three." },
        ],
      });
      assert.deepStrictEqual(yield* statusOf(set), "All three booked.");
      assert.strictEqual(missing.isError, true);
      // goodbots can't know what an outside agent had read.
      assert.deepStrictEqual(
        Array.map(yield* (yield* Projects.Service).list, ({ statusOrigins }) => statusOrigins),
        [[Origin.cases.Client.make({ client: "claude-code" })]],
      );
      assert.deepStrictEqual(
        Array.map(statusSet, ({ actor }) => actor),
        [Actor.cases.Outside.make({ client: "claude-code" })],
      );
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Projects.layer.pipe(
          Layer.provideMerge(SqliteDatabase.layer({ filename: ":memory:" })),
          Layer.provide(layerWebCrypto),
        ),
      ),
    ),
);
