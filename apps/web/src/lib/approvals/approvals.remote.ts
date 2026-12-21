import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { Actor } from "@goodbots/domain/activity";
import type { Approval } from "@goodbots/domain/approval";
import { ApprovalId, Decision, Requester } from "@goodbots/domain/approval";
import { error } from "@sveltejs/kit";
import type { Project } from "@goodbots/domain/project";
import type { Thread } from "@goodbots/domain/thread";
import { Array, DateTime, Effect, Match, Option, Schema, Stream, absurd } from "effect";
import { recentActivity } from "#lib/activity/activity.remote.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { approveLabel, labelOf, whyAsked } from "#lib/tools/labels.ts";

/** One approval waiting on you, as the page shows it. */
export interface Waiting {
  readonly id: string;
  /** Who asks: your agent's name, or the outside agent's, such as claude-code. */
  readonly who: string;
  /** What the call does, as you'd say it. */
  readonly what: string;
  /** The tool's name. */
  readonly name: string;
  /** Your agent's thread the call waits in. */
  readonly thread: { readonly id: string; readonly title: string } | undefined;
  /** The project the call acts in. */
  readonly project: { readonly id: string; readonly title: string } | undefined;
  /** The call's exact params, as indented JSON. */
  readonly params: string;
  readonly reason: string | undefined;
  /** What made the call ask, when goodbots' rules did. */
  readonly why: string | undefined;
  /** What the button that approves says. */
  readonly approve: string;
  readonly askedAt: string;
}

/** Indented, for reading. Params arrived as JSON, so they encode back; a failure is a defect. */
const encodeParams = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }));

const waitingOf = (
  agents: Agents.Interface,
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
      Outside: ({ client }) => Effect.succeed(client),
    }),
    encodeParams(approval.call.params).pipe(Effect.orDie),
  ]).pipe(
    Effect.map(([who, params]): Waiting => ({
      id: approval.id,
      who,
      what: labelOf(approval.call),
      name: approval.call.name,
      thread: Requester.match(approval.requester, {
        Agent: ({ threadId }) =>
          Option.getOrUndefined(
            Option.map(
              Array.findFirst(threads, ({ id }) => id === threadId),
              ({ id, title }) => ({
                id,
                title,
              }),
            ),
          ),
        Outside: () => undefined,
      }),
      project: Option.getOrUndefined(
        Option.map(
          Array.findFirst(projects, ({ id }) => id === approval.projectId),
          ({ id, title }) => ({ id, title }),
        ),
      ),
      params,
      reason: approval.reason,
      why: approval.ruledBy && whyAsked(approval.ruledBy),
      approve: approveLabel(approval.ruledBy),
      askedAt: DateTime.formatIso(approval.createdAt),
    })),
  );

/** What waits on you, oldest first, kept current while the page is open. */
export const waitingOnYou = query.live(() =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const approvals = yield* Approvals.Service;
      const agents = yield* Agents.Service;
      const threads = yield* Threads.Service;
      const projects = yield* Projects.Service;

      return approvals.watchPending.pipe(
        Stream.mapEffect((pending) =>
          Effect.flatMap(Effect.all([threads.list, projects.list]), ([allThreads, allProjects]) =>
            Effect.forEach(pending, (approval) =>
              waitingOf(agents, allThreads, allProjects, approval),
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
