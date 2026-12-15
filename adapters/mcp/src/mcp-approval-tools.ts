import { Approvals } from "@goodbots/core/approvals";
import type { Approval } from "@goodbots/domain/approval";
import {
  ApprovalId,
  ApprovalNotFound,
  CallIdTaken,
  Requester,
  ApprovalStatus,
  ToolCall,
} from "@goodbots/domain/approval";
import { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import { Duration, Effect, Layer, Option, Schedule, Schema, Stream, String, Struct } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";
import { McpRequestContext, ProgressToken } from "effect/ai/McpSchema";

/**
 * How long one call waits for your decision before it answers `pending`. A client that asked for progress hears
 * from the call while it waits, so it waits long and asks again a few times an hour. One that didn't hears nothing
 * until the answer, so it answers inside the shortest wait for a first byte we know of: Claude Code's 60 seconds.
 */
const patience = { heard: Duration.minutes(4), silent: Duration.seconds(50) };

/** How often a call that asked for progress hears it's alive, well inside any client's timeout. */
const heartbeat = Duration.seconds(5);

const Answer = Schema.Struct({
  approvalId: ApprovalId,
  status: ApprovalStatus,
  next: Text.annotate({ description: "What to do now." }),
});

const nextStep = {
  pending:
    "You haven't decided yet. Call wait_for_approval with this approvalId to keep waiting; it never expires.",
  approved: "Approved. Run the call exactly as you asked for it.",
  denied: "Denied. Don't run the call; tell the user, or find another way.",
} as const;

const RequestApproval = Tool.make("request_approval", {
  description:
    "Asks the user to approve one tool call before you run it, and waits for the decision: up to four minutes when you ask for progress, else under a minute. Asking again for the same call with the same callId answers the same approval.",
  parameters: Schema.Struct({
    call: ToolCall.annotate({
      description:
        "The exact call: the tool's name, its params, and your id for it, so asking twice asks once. A callId names one call: a different call needs a new one.",
    }),
    session: Schema.optionalKey(Schema.String.annotate({ description: "Your session id." })),
    projectId: Schema.optionalKey(ProjectId),
    reason: Schema.optionalKey(Text.annotate({ description: "Why, in one sentence." })),
  }),
  success: Answer,
  failure: Schema.Union([ProjectNotFound, CallIdTaken]),
  failureMode: "return",
  dependencies: [McpRequestContext],
});

const WaitForApproval = Tool.make("wait_for_approval", {
  description:
    "Waits for the user's decision on an approval you asked for: up to four more minutes when you ask for progress, else under a minute.",
  parameters: Schema.Struct({ approvalId: ApprovalId }),
  success: Answer,
  failure: ApprovalNotFound,
  failureMode: "return",
  dependencies: [McpRequestContext],
});

const toolkit = Toolkit.make(RequestApproval, WaitForApproval);

/** Tells the client the call is alive, every heartbeat, so it doesn't give up on it. */
const keepAlive = (server: McpServer.McpServer["Service"], progressToken: ProgressToken) =>
  Stream.fromSchedule(Schedule.spaced(heartbeat)).pipe(
    Stream.runForEach((progress) =>
      server.notifications["notifications/progress"]({
        progressToken,
        progress,
        message: "Waiting for the user's decision.",
      }),
    ),
    Effect.andThen(Effect.never),
  );

/** The approval once you decide it, or as it stands when patience runs out. */
const decisionOn = (
  approvals: Approvals.Interface,
  server: McpServer.McpServer["Service"],
  approval: Approval,
) =>
  Effect.gen(function* () {
    const { requestMetadata } = yield* McpRequestContext;
    const token = Schema.decodeUnknownOption(ProgressToken)(requestMetadata?.progressToken);

    return yield* approvals.watch(approval.id).pipe(
      Stream.runLast,
      // Approvals are never deleted, so the one in hand stays found.
      Effect.orDie,
      Effect.timeoutOption(Option.isSome(token) ? patience.heard : patience.silent),
      Effect.map((last) => Option.getOrElse(Option.flatten(last), () => approval)),
      Effect.raceFirst(
        Option.match(token, {
          onNone: () => Effect.never,
          onSome: (progressToken) => keepAlive(server, progressToken),
        }),
      ),
      Effect.map(({ id, status }) => ({ approvalId: id, status, next: nextStep[status] })),
    );
  });

/** Registers the approval tools on the MCP server. A requester is the client, by the name it gave in its handshake. */
export const layer = McpServer.toolkit(toolkit).pipe(
  Layer.provide(
    toolkit.toLayer(
      Effect.gen(function* () {
        const approvals = yield* Approvals.Service;
        const server = yield* McpServer.McpServer;

        return toolkit.of({
          request_approval: Effect.fn("McpApprovalTools.request")(function* (params) {
            const { clientInfo } = yield* McpRequestContext;

            const approval = yield* approvals.request({
              requester: Requester.cases.Outside.make({
                // The name the client gave, as a Text: trimmed, never blank.
                client: String.trim(clientInfo?.name ?? "") || "unknown",
                ...Struct.pick(params, ["session"]),
              }),
              ...Struct.omit(params, ["session"]),
            });

            return yield* decisionOn(approvals, server, approval);
          }),
          wait_for_approval: Effect.fn("McpApprovalTools.wait")(function* ({ approvalId }) {
            return yield* decisionOn(approvals, server, yield* approvals.get(approvalId));
          }),
        });
      }),
    ),
  ),
);

export * as McpApprovalTools from "./mcp-approval-tools.ts";
