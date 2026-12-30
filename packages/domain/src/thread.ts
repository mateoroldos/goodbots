import { Array, Schema } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { ProjectId } from "./project-id.ts";
import { ScheduleId } from "./schedule-id.ts";
import { Text } from "./text.ts";

export const ThreadId = PrefixedId("thr", "ThreadId");

export type ThreadId = typeof ThreadId.Type;

/** A full git commit id in the workspace repository. */
export const CommitId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9a-f]{40}$/)),
  Schema.brand("CommitId"),
);

export type CommitId = typeof CommitId.Type;

/**
 * Who gave a thread its title: its first `message`, cut; a `model`, from that message; or `you`. Each writes over
 * the ones before it only, so nothing writes over a title you gave.
 */
export const Named = Schema.Literals(["message", "model", "you"]);

export type Named = typeof Named.Type;

/** A conversation between you and one agent, usually inside a project. */
export const Thread = Schema.Struct({
  id: ThreadId,
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  /** The schedule it is a run of. */
  scheduleId: Schema.optionalKey(ScheduleId),
  title: Text,
  named: Named,
  createdAt: Schema.DateTimeUtcFromString,
  /** The workspace commit the thread started on: the instructions its agent followed. Absent when the workspace had no version to name. */
  startedOn: Schema.optionalKey(CommitId),
});

export type Thread = typeof Thread.Type;

/** The most characters of a first message that title its thread. */
const titleLength = 48;

/**
 * The title of a thread that starts with `text`: its first line, and when that is long, its first words, ending in
 * "…". A word longer than half the title is cut where the title ends. Trimmed and not empty when `text` is.
 */
export const titleFrom = (text: string): string => {
  const line = text
    .trimStart()
    .split(/[\r\n\v\f\u2028\u2029]/, 1)
    .join("")
    .trimEnd();

  const letters = Array.fromIterable(new Intl.Segmenter().segment(line));

  if (letters.length <= titleLength) {
    return line;
  }

  const head = letters
    .slice(0, titleLength)
    .map(({ segment }) => segment)
    .join("");

  // The word the cut falls in goes, unless the cut falls at its end.
  const whole = /\s/.test(letters[titleLength]?.segment ?? "") ? head : head.replace(/\s+\S*$/, "");
  const kept = whole.length * 2 < head.length ? head : whole;

  return `${kept.trimEnd()}…`;
};

/** What you choose when you start a thread. */
export const StartThread = Schema.Struct({
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  title: Text,
});

export type StartThread = typeof StartThread.Type;

export class ThreadNotFound extends Schema.TaggedError<
  ThreadNotFound,
  { readonly brand: unique symbol }
>()("ThreadNotFound", { threadId: ThreadId }, { httpApiStatus: 404 }) {}
