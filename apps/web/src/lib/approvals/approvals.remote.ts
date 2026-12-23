import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import type { Agent } from "@goodbots/domain/agent";
import type { Approval } from "@goodbots/domain/approval";
import { ApprovalId, Decision, Requester } from "@goodbots/domain/approval";
import { error } from "@sveltejs/kit";
import type { Project } from "@goodbots/domain/project";
import type { Thread } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Match, Option, Schema, Struct } from "effect";
import { agentName } from "#lib/agents/agent-name.ts";
import type { CallView } from "#lib/tools/call-view.ts";
import { callView, forgets } from "#lib/tools/call-view.ts";
import type { RowView } from "#lib/approvals/row-view.ts";
import { rowView } from "#lib/approvals/row-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { exact, readable } from "#lib/text/agent-text.ts";
import { whyAsked } from "#lib/tools/why-asked.ts";

/** One approval waiting on you, as the page shows it. */
export interface WaitingApproval {
  readonly id: string;
  /** Who asks: your agent's name, or the outside agent's, such as claude-code. */
  readonly who: string;
  /** It isn't one of your agents: it chose its own name, which may be one of theirs. */
  readonly isOutside: boolean;
  /** The call's own id, by which its thread knows it. */
  readonly callId: string | undefined;
  /** What the call does, in words. */
  readonly call: CallView;
  /** What its row says, and whether you can approve it there. */
  readonly row: RowView;
  /** Your agent's thread the call waits in. */
  readonly thread: { readonly id: string; readonly title: string } | undefined;
  /** The project the call acts in. */
  readonly project: { readonly id: string; readonly title: string } | undefined;
  /** The exact call, its tool's name and params, as indented JSON. */
  readonly exactCall: string;
  readonly reason: string | undefined;
  /** What made the call ask, when goodbots' rules did. */
  readonly why: string | undefined;
  readonly askedAt: string;
}

/** Indented, for reading. Params arrived as JSON, so they encode back; a failure is a defect. */
const encodeCall = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }));

/** The memory a Forget names, while its thread can still read it. */
const memoryOf = (memories: Memories.Interface, approval: Approval) =>
  Option.match(forgets(approval), {
    onNone: () => Effect.succeedNone,
    onSome: (memoryId) =>
      Effect.map(memories.readableIn(approval.projectId), (all) =>
        Array.findFirst(all, ({ id }) => id === memoryId),
      ),
  });

const waitingOf = (
  agents: ReadonlyArray<Agent>,
  memories: Memories.Interface,
  threads: ReadonlyArray<Thread>,
  projects: ReadonlyArray<Project>,
  approval: Approval,
) =>
  Effect.all([
    encodeCall(Struct.pick(approval.call, ["name", "params"])).pipe(Effect.orDie),
    memoryOf(memories, approval),
  ]).pipe(
    Effect.map(([exactCall, memory]): WaitingApproval => {
      const who = Requester.match(approval.requester, {
        Agent: ({ agentId }) => agentName(agents, agentId),
        Outside: ({ client }) => readable(client),
      });

      const asked = {
        call: approval.call,
        isOutside: Requester.guards.Outside(approval.requester),
        ruledBy: approval.ruledBy,
        readOutside: approval.readOutside,
      };

      const around = {
        project: projects.find(({ id }) => id === approval.projectId),
        memory: Option.getOrUndefined(memory),
      };

      const call = callView(asked, around);

      const project = around.project && {
        id: around.project.id,
        title: readable(around.project.title),
      };

      return {
        id: approval.id,
        who,
        isOutside: asked.isOutside,
        callId: approval.call.callId,
        call,
        row: rowView(asked, call, { project: project?.title, who }),
        thread: Requester.match(approval.requester, {
          Agent: ({ threadId }) =>
            Option.getOrUndefined(
              Option.map(
                Array.findFirst(threads, ({ id }) => id === threadId),
                ({ id, title }) => ({ id, title: readable(title) }),
              ),
            ),
          Outside: () => undefined,
        }),
        project,
        exactCall: exact(exactCall),
        reason: approval.reason && readable(approval.reason),
        why: whyAsked(approval),
        askedAt: DateTime.formatIso(approval.createdAt),
      };
    }),
  );

/** What waits on you, oldest first. The layout reads it again after each change with activity, as every request and decision is one. */
export const waitingOnYou = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const memories = yield* Memories.Service;

      const [pending, agents, threads, projects] = yield* Effect.all([
        Approvals.Service.use((approvals) => approvals.pending),
        Agents.Service.use((agents) => agents.list),
        Threads.Service.use((threads) => threads.list),
        Projects.Service.use((projects) => projects.list),
      ]);

      return yield* Effect.forEach(pending, (approval) =>
        waitingOf(agents, memories, threads, projects, approval),
      );
    }),
  ),
);

/** Approves or denies an approval; the agent waiting on it gets the answer, and your activity shows the decision. */
export const decide = command(
  Schema.toStandardSchemaV1(Schema.Struct({ approvalId: ApprovalId, decision: Decision })),
  ({ approvalId, decision }) =>
    CoreRuntime.run(
      Approvals.Service.use((approvals) =>
        Effect.asVoid(approvals.decide(approvalId, decision, Actor.cases.You.make({}))),
      ),
      (failure) =>
        Match.valueTags(failure, {
          ApprovalNotFound: () => error(404, "This approval doesn't exist."),
          ApprovalConflict: ({ status }) => error(409, `You already ${status} this.`),
        }),
    ),
);
