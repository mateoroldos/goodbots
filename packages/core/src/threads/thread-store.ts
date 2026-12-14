import type { Attribution } from "@goodbots/domain/activity";
import type { Message } from "@goodbots/domain/message";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { Thread, ThreadId, ThreadNotFound } from "@goodbots/domain/thread";
import type { Effect } from "effect";
import { Context } from "effect";

/** Where threads and their messages are kept. Inserts never overwrite; a duplicate id is a defect. */
export interface Interface {
  /** Records who started it in the activity log, in the same write. */
  readonly add: (thread: Thread, by: Attribution) => Effect.Effect<void, ProjectNotFound>;
  readonly get: (threadId: ThreadId) => Effect.Effect<Thread, ThreadNotFound>;
  /** Newest first. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  readonly append: (message: Message) => Effect.Effect<void, ThreadNotFound>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ThreadStore") {}

export * as ThreadStore from "./thread-store.ts";
