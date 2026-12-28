import { Array, Option, Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { CommitId, ThreadId } from "./thread.ts";

export const TurnId = PrefixedId("trn", "TurnId");

export type TurnId = typeof TurnId.Type;

/** What started a turn. */
export const Trigger = Schema.TaggedUnion({
  /** Your message, which carries this turn's id. */
  You: {},
  /** A date of the schedule its thread is a run of, or your Run now. */
  Schedule: {},
});

export type Trigger = typeof Trigger.Type;

/** Where a turn is. `done` and `interrupted` are final, and so is `failed` unless you have it tried again. */
export const Status = Schema.Literals([
  "queued",
  "running",
  "waiting",
  "done",
  "failed",
  "interrupted",
]);

export type Status = typeof Status.Type;

/** A turn that hasn't ended yet: it can still run, and you can still cancel it. */
export const unfinishedStatuses: ReadonlyArray<Status> = ["queued", "running", "waiting"];

/**
 * Why a turn failed. Saved with the turn, so it names what happened, not the error that said so: renaming an error
 * never changes a saved turn.
 * - `signedOut`: the model's provider refused goodbots' key or sign-in.
 * - `limited`: the provider is limiting goodbots, or its quota ran out.
 * - `unreachable`: the provider is down, or the network is.
 * - `refused`: the provider refused the request for another reason, which `detail` gives.
 * - `emptyReply`: the agent answered with nothing.
 * - `agentMissing`: the thread's agent has no file goodbots can read.
 * - `modelUnknown`: the agent's model isn't one goodbots knows.
 * - `bug`: a bug in goodbots; the log has it.
 */
export const TurnFailure = Schema.Literals([
  "signedOut",
  "limited",
  "unreachable",
  "refused",
  "emptyReply",
  "agentMissing",
  "modelUnknown",
  "bug",
]);

export type TurnFailure = typeof TurnFailure.Type;

/** What can happen to a turn. */
export const Event = Schema.TaggedUnion({
  /** `startedOn` is the version the turn's agent was read at, when there is one. */
  Start: { startedOn: Schema.optionalKey(CommitId) },
  /** The turn needs you, for an approval. */
  Wait: {},
  /** `resumedOn` is the version the turn's agent was read at to go on, when there is one. */
  Resume: { resumedOn: Schema.optionalKey(CommitId) },
  Finish: {},
  /** The full cause is in the log. `detail` is the model provider's own words, when it gave some. */
  Fail: { reason: TurnFailure, detail: Schema.optionalKey(Schema.String) },
  /** You had it tried again, from the start. */
  TryAgain: {},
  /** You stopped it. */
  Cancel: {},
  /** goodbots stopped it: a dropped request or a restart. */
  Interrupt: {},
});

export type Event = typeof Event.Type;

/** A turn holds a failure exactly when it failed, and a provider's words only with a failure. */
export const turnFailsOnlyWhenFailed = Schema.makeFilter(
  (turn: {
    readonly status: Status;
    readonly failure?: TurnFailure;
    readonly failureDetail?: string;
  }) =>
    (turn.status === "failed") === (turn.failure !== undefined) &&
    (turn.failureDetail === undefined || turn.failure !== undefined)
      ? undefined
      : `A ${turn.status} turn can't hold ${turn.failure === undefined ? "a failure's detail without its failure" : `the failure "${turn.failure}"`}.`,
);

/** One run of an agent in a thread, from its trigger to its end. Its UUIDv7 id orders it within the thread. */
export const Turn = Schema.Struct({
  id: TurnId,
  threadId: ThreadId,
  trigger: Trigger,
  status: Status,
  /** Present when `status` is `failed`. */
  failure: Schema.optionalKey(TurnFailure),
  /** What the model's provider said, when it failed the turn. */
  failureDetail: Schema.optionalKey(Schema.String),
  /**
   * The workspace commit the turn started on: the instructions its agent followed. Absent before it starts, and when
   * the workspace had no version to name.
   */
  startedOn: Schema.optionalKey(CommitId),
  /**
   * The commit the turn last went on with, after an approval: it reads its agent again then, so its later steps
   * follow these instructions. Absent when it never waited, or the workspace had no version to name then.
   */
  resumedOn: Schema.optionalKey(CommitId),
  createdAt: Schema.DateTimeUtcFromString,
  updatedAt: Schema.DateTimeUtcFromString,
}).check(turnFailsOnlyWhenFailed);

export type Turn = typeof Turn.Type;

/** Every move a turn can make: from a status, on an event, to a status. */
const moves = [
  ["queued", "Start", "running"],
  ["queued", "Cancel", "interrupted"],
  ["queued", "Interrupt", "interrupted"],
  ["running", "Wait", "waiting"],
  ["running", "Finish", "done"],
  ["running", "Fail", "failed"],
  ["running", "Cancel", "interrupted"],
  ["running", "Interrupt", "interrupted"],
  ["waiting", "Resume", "running"],
  ["waiting", "Cancel", "interrupted"],
  ["failed", "TryAgain", "queued"],
] as const satisfies ReadonlyArray<readonly [Status, Event["_tag"], Status]>;

/** The status `event` moves a turn to, or none when the turn can't take it. */
export const next = (status: Status, event: Event): Option.Option<Status> =>
  Option.map(
    Array.findFirst(moves, ([from, on]) => from === status && on === event._tag),
    ([, , to]) => to,
  );

/** The turn was not where the event needs it: it already moved on, or never could. */
export class TurnConflict extends Schema.TaggedError<
  TurnConflict,
  { readonly brand: unique symbol }
>()(
  "TurnConflict",
  { turnId: TurnId, status: Status, event: Schema.String },
  { httpApiStatus: 409 },
) {}

export class TurnNotFound extends Schema.TaggedError<
  TurnNotFound,
  { readonly brand: unique symbol }
>()("TurnNotFound", { turnId: TurnId }, { httpApiStatus: 404 }) {}
