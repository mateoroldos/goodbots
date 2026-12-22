import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import type { Approval } from "@goodbots/domain/approval";
import { ApprovalId, Decision, Requester } from "@goodbots/domain/approval";
import { error } from "@sveltejs/kit";
import type { Project } from "@goodbots/domain/project";
import type { Thread } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Match, Option, Schema, Stream, Struct, absurd } from "effect";
import { recentActivity } from "#lib/activity/activity.remote.ts";
import type { CallView } from "#lib/approvals/call-view.ts";
import { callView, forgets } from "#lib/approvals/call-view.ts";
import type { RowView } from "#lib/approvals/row-view.ts";
import { rowView } from "#lib/approvals/row-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { exact, readable } from "#lib/text/agent-text.ts";
import { whyAsked } from "#lib/tools/labels.ts";

/** One approval waiting on you, as the page shows it. */
export interface Waiting {
  readonly id: string;
  /** Who asks: your agent's name, or the outside agent's, such as claude-code. */
  readonly who: string;
  /** It isn't one of your agents: it chose its own name, which may be one of theirs. */
  readonly isOutside: boolean;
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
  agents: Agents.Interface,
  memories: Memories.Interface,
  threads: ReadonlyArray<Thread>,
  projects: ReadonlyArray<Project>,
  approval: Approval,
) =>
  Effect.all([
    Requester.match(approval.requester, {
      Agent: ({ agentId }) =>
        agents.get(agentId).pipe(
          Effect.map(({ agent }) => agent.name),
          Effect.orElseSucceed(() => `${agentId} (renamed or removed)`),
        ),
      Outside: ({ client }) => Effect.succeed(readable(client)),
    }),
    encodeCall(Struct.pick(approval.call, ["name", "params"])).pipe(Effect.orDie),
    memoryOf(memories, approval),
  ]).pipe(
    Effect.map(([who, exactCall, memory]): Waiting => {
      const asked = {
        call: approval.call,
        isOutside: Requester.guards.Outside(approval.requester),
        ruledBy: approval.ruledBy,
      };

      const around = {
        project: projects.find(({ id }) => id === approval.projectId),
        memory: Option.getOrUndefined(memory),
      };

      return {
        id: approval.id,
        who,
        isOutside: asked.isOutside,
        call: callView(asked, around),
        row: rowView(asked, around, who),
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
        project: Option.getOrUndefined(
          Option.map(
            Array.findFirst(projects, ({ id }) => id === approval.projectId),
            ({ id, title }) => ({ id, title: readable(title) }),
          ),
        ),
        exactCall: exact(exactCall),
        reason: approval.reason && readable(approval.reason),
        why: approval.ruledBy && readable(whyAsked(approval.ruledBy)),
        askedAt: DateTime.formatIso(approval.createdAt),
      };
    }),
  );

/** What waits on you, oldest first, kept current while the page is open. */
export const waitingOnYou = query.live(() =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const approvals = yield* Approvals.Service;
      const agents = yield* Agents.Service;
      const memories = yield* Memories.Service;
      const threads = yield* Threads.Service;
      const projects = yield* Projects.Service;

      return approvals.watchPending.pipe(
        Stream.mapEffect((pending) =>
          Effect.flatMap(Effect.all([threads.list, projects.list]), ([allThreads, allProjects]) =>
            Effect.forEach(pending, (approval) =>
              waitingOf(agents, memories, allThreads, allProjects, approval),
            ),
          ),
        ),
      );
    }).pipe(Stream.unwrap),
    absurd,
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
    ).then(() => recentActivity().refresh()),
);
