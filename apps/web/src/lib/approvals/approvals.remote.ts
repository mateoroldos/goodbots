import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Links } from "@goodbots/core/links";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Schedules } from "@goodbots/core/schedules";
import { Settings } from "@goodbots/core/settings";
import { Tasks } from "@goodbots/core/tasks";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import type { Approval } from "@goodbots/domain/approval";
import { ApprovalId, Decision, Requester } from "@goodbots/domain/approval";
import type { Face } from "@goodbots/domain/face";
import { error } from "@sveltejs/kit";
import { DateTime, Effect, Match, Schema, Struct } from "effect";
import { agentShown } from "#lib/agents/agent-name.ts";
import type { Known } from "#lib/approvals/approval-words.ts";
import type { GivenMemories } from "#lib/approvals/approval-words.ts";
import { approvalWords } from "#lib/approvals/approval-words.ts";
import { decisionWords } from "#lib/approvals/decision-words.ts";
import type { CallView } from "#lib/tools/call-view.ts";
import type { RowView } from "#lib/approvals/row-view.ts";
import { rowView } from "#lib/approvals/row-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { exact, readable } from "#lib/text/agent-text.ts";

/** One approval waiting on you, as the page shows it. */
export interface WaitingApproval {
  readonly id: string;
  /** Who asks: your agent's name, or the outside agent's in quotes, such as "claude-code". */
  readonly who: string;
  /** What your agent looks like, if its file says it. */
  readonly face: Face | undefined;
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
  /** Where to see the memories `why` names. */
  readonly memories: GivenMemories | undefined;
  /** Its thread holds outside text, which may be what asked for this. */
  readonly isAfterOutside: boolean;
  readonly askedAt: string;
}

/** Indented, for reading. Params arrived as JSON, so they encode back; a failure is a defect. */
const encodeCall = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }));

/** The thread `approval` waits in: none for an outside agent's, or once it is gone. */
const threadOf = ({ requester }: Approval) =>
  Requester.match(requester, {
    Agent: ({ threadId }) =>
      Threads.Service.use((threads) => threads.get(threadId)).pipe(
        Effect.map(({ id, title }) => ({ id, title: readable(title) })),
        Effect.orElseSucceed(() => undefined),
      ),
    Outside: () => Effect.succeed(undefined),
  });

const waitingOf = (approval: Approval, known: Known) =>
  Effect.all([
    encodeCall(Struct.pick(approval.call, ["name", "params"])).pipe(Effect.orDie),
    approvalWords(approval, known),
    threadOf(approval),
  ]).pipe(
    Effect.map(
      ([
        exactCall,
        { who, asked, call, project: its, reason, why, memories },
        thread,
      ]): WaitingApproval => {
        const project = its && { id: its.id, title: readable(its.title) };

        return {
          id: approval.id,
          who,
          face: Requester.match(approval.requester, {
            Agent: ({ agentId }) => agentShown(known.agents, agentId).face,
            Outside: () => undefined,
          }),
          isOutside: asked.isOutside,
          callId: approval.call.callId,
          call,
          row: rowView(asked, call, { project: project?.title, who }),
          thread,
          project,
          exactCall: exact(exactCall),
          reason,
          why,
          memories,
          isAfterOutside: asked.read !== undefined || asked.given !== undefined,
          askedAt: DateTime.formatIso(approval.createdAt),
        };
      },
    ),
  );

/** What waits on you, oldest first. The layout reads it again after each change with activity, as every request and decision is one. */
export const waitingOnYou = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const memories = yield* Memories.Service;
      const schedules = yield* Schedules.Service;
      const links = yield* Links.Service;
      const tasks = yield* Tasks.Service;

      const [pending, agents, projects, settings] = yield* Effect.all([
        Approvals.Service.use((approvals) => approvals.pending),
        Agents.Service.use((agents) => agents.list),
        Projects.Service.use((projects) => projects.list),
        Settings.Service.use((settings) => settings.current),
      ]);

      return yield* Effect.forEach(pending, (approval) =>
        waitingOf(approval, { agents, projects, memories, schedules, links, tasks, settings }),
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
          ApprovalConflict: ({ status }) =>
            error(409, `You already ${decisionWords[status].toLowerCase()} this.`),
        }),
    ),
);
