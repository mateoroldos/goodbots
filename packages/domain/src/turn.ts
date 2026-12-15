import { Array, Option, Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";

export const TurnId = PrefixedId("trn", "TurnId");

export type TurnId = typeof TurnId.Type;

/** What started a turn. Schedules and channels join as new cases. */
export const Trigger = Schema.TaggedUnion({
  /** Your message, which carries this turn's id. */
  You: {},
});

export type Trigger = typeof Trigger.Type;

/** Where a turn is. `done`, `failed` and `interrupted` are final. */
export const Status = Schema.Literals([
  "queued",
  "running",
  "waiting",
  "done",
  "failed",
  "interrupted",
]);

export type Status = typeof Status.Type;

/** What can happen to a turn. */
export const Event = Schema.TaggedUnion({
  Start: {},
  /** The turn needs you, for an approval. */
  Wait: {},
  Resume: {},
  Finish: {},
  /**
   * `reason` is a short tag, such as `RateLimitError`; the full cause is in the log. `detail` is the model provider's
   * own words, when it gave some.
   */
  Fail: { reason: Text, detail: Schema.optionalKey(Schema.String) },
  /** You stopped it. */
  Cancel: {},
  /** goodbots stopped it: a dropped request or a restart. */
  Interrupt: {},
});

export type Event = typeof Event.Type;

/** One run of an agent in a thread, from its trigger to its end. Its UUIDv7 id orders it within the thread. */
export const Turn = Schema.Struct({
  id: TurnId,
  threadId: ThreadId,
  trigger: Trigger,
  status: Status,
  /** Present when `status` is `failed`. */
  failure: Schema.optionalKey(Text),
  /** What the model's provider said, when it failed the turn. */
  failureDetail: Schema.optionalKey(Schema.String),
  createdAt: Schema.DateTimeUtcFromString,
  updatedAt: Schema.DateTimeUtcFromString,
});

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
