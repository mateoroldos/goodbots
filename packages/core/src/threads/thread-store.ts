import type { Attribution } from "@goodbots/domain/activity";
import type { FileNotFound } from "@goodbots/domain/file";
import type { Message, MessageId, MessageIdTaken, ToolResultPart } from "@goodbots/domain/message";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { Thread, ThreadId, ThreadNotFound } from "@goodbots/domain/thread";
import type { Event, Turn, TurnConflict, TurnId, TurnNotFound } from "@goodbots/domain/turn";
import type { DateTime, Effect, Option } from "effect";
import { Context } from "effect";

/** A thread, with its last turn. */
export interface LastTurn {
  readonly thread: Thread;
  readonly turn: Turn;
}

/** Where threads, their messages and their turns are kept. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who started it in the activity log, in the same write. */
  readonly add: (thread: Thread, by: Attribution) => Effect.Effect<void, ProjectNotFound>;
  readonly get: (threadId: ThreadId) => Effect.Effect<Thread, ThreadNotFound>;
  /**
   * Gives the thread the title `title` as yours, and records who named it in the activity log, in the same write.
   * The title it has already records nothing.
   */
  readonly rename: (
    threadId: ThreadId,
    title: string,
    at: DateTime.Utc,
    by: Attribution,
  ) => Effect.Effect<Thread, ThreadNotFound>;
  /**
   * Gives the thread the title `title` a model wrote, with its activity, while its title is still the one cut from
   * its first message. None, and nothing written, once a model or you named it.
   */
  readonly name: (
    threadId: ThreadId,
    title: string,
    at: DateTime.Utc,
    by: Attribution,
  ) => Effect.Effect<Option.Option<Thread>, ThreadNotFound>;
  /** Newest first, without the runs of schedules you haven't written in. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  /** The threads whose last turn failed, runs of schedules too: the oldest turn first. */
  readonly failed: Effect.Effect<ReadonlyArray<ThreadId>>;
  readonly append: (message: Message) => Effect.Effect<void, ThreadNotFound>;
  /** Adds `results` to a stored step's message, after its parts: the results of calls that ran after the step. */
  readonly answer: (
    messageId: MessageId,
    results: ReadonlyArray<ToolResultPart>,
  ) => Effect.Effect<void>;
  /**
   * Stores a queued turn and your message that triggers it in one write, unless a message with that id is stored
   * already: then the same message answers as stored, and another message fails.
   */
  readonly queue: (
    turn: Turn,
    message: Message,
  ) => Effect.Effect<Message, ThreadNotFound | MessageIdTaken | FileNotFound>;
  /**
   * Stores your message in the turn it names, one that waits on you, unless a message with that id is stored already:
   * then the same message answers as stored, and another message fails.
   */
  readonly join: (
    message: Message,
  ) => Effect.Effect<Message, ThreadNotFound | MessageIdTaken | FileNotFound>;
  /**
   * Gives every message of the thread's queued turns to its running or waiting turn, else to `turnId`, in one write:
   * after what the thread holds, in the order you sent them. The turns they came from are gone. Answers the turn that
   * has them; none when no turn was queued, or none could take them.
   */
  readonly take: (threadId: ThreadId, turnId: TurnId) => Effect.Effect<Option.Option<TurnId>>;
  /**
   * Moves a turn by `event`, only from the status it is in when the write lands. Answers the moved turn; one tried
   * again keeps nothing of how it failed.
   */
  readonly advance: (
    turnId: TurnId,
    event: Event,
  ) => Effect.Effect<Turn, TurnNotFound | TurnConflict>;
  /** Every queued, running or waiting turn, in any thread, oldest first. */
  readonly unfinished: Effect.Effect<ReadonlyArray<Turn>>;
  /**
   * How many of a project's threads have a last turn that ended by itself after `since`. The turn `except` doesn't
   * count, nor does a schedule's run you wrote nothing in.
   */
  readonly countFinishedSince: (
    projectId: ProjectId,
    since: DateTime.Utc,
    except: TurnId | undefined,
  ) => Effect.Effect<number>;
  /**
   * The last turn of each of a project's threads, runs of schedules too, that moved after `since`: the oldest turn
   * first.
   */
  readonly lastTurns: (
    projectId: ProjectId,
    since: DateTime.Utc,
  ) => Effect.Effect<ReadonlyArray<LastTurn>>;
  /** Oldest first. */
  readonly turns: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Turn>, ThreadNotFound>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ThreadStore") {}

export * as ThreadStore from "./thread-store.ts";
