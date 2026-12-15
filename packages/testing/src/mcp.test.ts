import { assert, it } from "@effect/vitest";
import { Approvals } from "@goodbots/core/approvals";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Approval, Decision } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import { McpApprovalTools } from "@goodbots/mcp/mcp-approval-tools";
import { Array, Effect, Fiber, Option, Queue, Schema } from "effect";
import { McpProtocol, McpTest } from "effect/ai";
import type { McpSchema } from "effect/ai";
import { TestClock } from "effect/testing";
import { approvals, uuid } from "./fixtures.ts";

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
    service.decide(approval.id, decision, {
      activityId: ActivityId.fromUuid(uuid(1)),
      actor: Actor.cases.You.make({}),
    }),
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
