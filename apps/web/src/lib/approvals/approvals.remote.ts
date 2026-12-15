import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Approvals } from "@goodbots/core/approvals";
import { Actor } from "@goodbots/domain/activity";
import type { Approval } from "@goodbots/domain/approval";
import { ApprovalId, Decision, Requester } from "@goodbots/domain/approval";
import { error } from "@sveltejs/kit";
import { DateTime, Effect, Match, Schema, Stream, absurd } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

/** One approval waiting on you, as the page shows it. */
export interface Waiting {
  readonly id: string;
  /** Who asks: your agent's name, or the outside agent's, such as claude-code. */
  readonly who: string;
  /** The tool's name. */
  readonly name: string;
  /** The call's exact params, as indented JSON. */
  readonly params: string;
  readonly reason: string | undefined;
  readonly askedAt: string;
}

/** Indented, for reading. Params arrived as JSON, so they encode back; a failure is a defect. */
const encodeParams = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }));

const waitingOf = (agents: Agents.Interface, approval: Approval) =>
  Effect.all([
    Requester.match(approval.requester, {
      Agent: ({ agentId }) =>
        agents.get(agentId).pipe(
          Effect.map(({ agent }) => agent.name),
          Effect.orElseSucceed(() => "An agent no longer in the workspace"),
        ),
      Outside: ({ client }) => Effect.succeed(client),
    }),
    encodeParams(approval.call.params).pipe(Effect.orDie),
  ]).pipe(
    Effect.map(([who, params]): Waiting => ({
      id: approval.id,
      who,
      name: approval.call.name,
      params,
      reason: approval.reason,
      askedAt: DateTime.formatIso(approval.createdAt),
    })),
  );

/** What waits on you, oldest first, kept current while the page is open. */
export const waitingOnYou = query.live(() =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const approvals = yield* Approvals.Service;
      const agents = yield* Agents.Service;

      return approvals.watchPending.pipe(
        Stream.mapEffect((pending) =>
          Effect.forEach(pending, (approval) => waitingOf(agents, approval)),
        ),
      );
    }).pipe(Stream.unwrap),
    absurd,
  ),
);

/** Approves or denies an approval; the agent waiting on it gets the answer. */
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
