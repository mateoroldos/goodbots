import { Predicate, Schema } from "effect";
import { AgentId } from "./agent.ts";
import { AllGiven } from "./given.ts";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { RuledBy } from "./rule.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";
import { Text } from "./text.ts";

export const ApprovalId = PrefixedId("apr", "ApprovalId");

export type ApprovalId = typeof ApprovalId.Type;

/** Who asks: one of your agents, or an agent goodbots doesn't run, such as Claude Code, through its hook. */
export const Requester = Schema.TaggedUnion({
  /** `turnId` is the turn the call waits in, in thread `threadId`; it goes on once you decide. */
  Agent: { agentId: AgentId, threadId: ThreadId, turnId: TurnId },
  /** `client` names the agent, such as `claude-code`; `session` is its own session id, when it has one. */
  Outside: { client: Text, session: Schema.optionalKey(Schema.String) },
});

export type Requester = typeof Requester.Type;

/**
 * The exact call an approval allows: the tool's name, its params, and the requester's id for the call, when it has one.
 * The same requester asking for the same call again, by its call id, gets the same approval; a call id names one call.
 * Your agents' approvals name it with `callIdIn`; a `ChangeStartedUnasked` entry keeps the model's own id, as its step has none yet.
 */
export const ToolCall = Schema.Struct({
  name: Text,
  params: Schema.Unknown,
  callId: Schema.optionalKey(Schema.String),
});

export type ToolCall = typeof ToolCall.Type;

/** The most levels of lists and objects, and characters of JSON, that an outside agent's call may have. */
const most = { levels: 16, characters: 100_000 };

/** Whether a call's params nest deeper than `levels`. Goes a level at a time, as calling itself could run out of stack. */
const isDeeperThan = (levels: number, { params }: ToolCall) => {
  let level = [params];

  for (let depth = 0; depth <= levels && level.length > 0; depth += 1) {
    level = level.flatMap((value) =>
      Predicate.isObjectOrArray(value) ? Object.values(value) : [],
    );
  }

  return level.length > 0;
};

/**
 * A call small enough to show whole. An approval never expires and Home shows every param, so one it can't show
 * would break the page until it is decided, which takes the page.
 */
export const ShowableCall = ToolCall.check(
  Schema.makeFilter((call) => {
    if (isDeeperThan(most.levels, call)) {
      return `params nests deeper than ${most.levels} levels, too deep to show the user. Ask with flatter params.`;
    }

    const { length } = JSON.stringify(call);

    return length > most.characters
      ? `The call is ${length} characters of JSON, too long to show the user: the most is ${most.characters}. Save the long part to a file and ask with its path, or split the call.`
      : undefined;
  }),
);

export const Decision = Schema.Literals(["approved", "denied"]);

export type Decision = typeof Decision.Type;

export const ApprovalStatus = Schema.Literals(["pending", "approved", "denied"]);

export type ApprovalStatus = typeof ApprovalStatus.Type;

/** An approval holds when it was decided exactly when it was. */
export const approvalDatedWhenDecided = Schema.makeFilter(
  (approval: { readonly status: ApprovalStatus; readonly decidedAt?: unknown }) =>
    (approval.status === "pending") === (approval.decidedAt === undefined)
      ? undefined
      : approval.status === "pending"
        ? "A pending approval can't have been decided."
        : `An ${approval.status} approval needs the time it was decided.`,
);

/** An action waiting on you. It never expires; once decided, its decision never changes. */
export const Approval = Schema.Struct({
  id: ApprovalId,
  requester: Requester,
  call: ToolCall,
  /** The project it acts in, so its activity reads there. */
  projectId: Schema.optionalKey(ProjectId),
  /** Why the requester wants it, in its words. */
  reason: Schema.optionalKey(Text),
  /** What made the call ask, as it was then: your agent's file or `goodbots.yaml` may say otherwise since. An outside agent's has none. */
  ruledBy: Schema.optionalKey(RuledBy),
  /** The text from outside goodbots its thread had read before the call, as that may be what asked for it. */
  read: Schema.optionalKey(Origins),
  /** What its thread had been given with outside text behind it, as that may be too. */
  given: Schema.optionalKey(AllGiven),
  status: ApprovalStatus,
  createdAt: Schema.DateTimeUtcFromString,
  decidedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
}).check(approvalDatedWhenDecided);

export type Approval = typeof Approval.Type;

export class ApprovalNotFound extends Schema.TaggedError<
  ApprovalNotFound,
  { readonly brand: unique symbol }
>()("ApprovalNotFound", { approvalId: ApprovalId }, { httpApiStatus: 404 }) {}

/** You decided it already, the other way. */
export class ApprovalConflict extends Schema.TaggedError<
  ApprovalConflict,
  { readonly brand: unique symbol }
>()(
  "ApprovalConflict",
  { approvalId: ApprovalId, status: Decision, decision: Decision },
  { httpApiStatus: 409 },
) {}

/** Its requester used this call id for a different call, so it can't name this one. */
export class CallIdTaken extends Schema.TaggedError<
  CallIdTaken,
  { readonly brand: unique symbol }
>()("CallIdTaken", { callId: Schema.String, approvalId: ApprovalId }, { httpApiStatus: 422 }) {}
