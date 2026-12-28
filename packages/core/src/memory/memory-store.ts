import type { Attribution } from "@goodbots/domain/activity";
import type { Memory, MemoryId, MemoryNotFound, MemorySource } from "@goodbots/domain/memory";
import type { MemoryState, MemoryVersion } from "@goodbots/domain/memory-version";
import type { Origins } from "@goodbots/domain/origin";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { Effect } from "effect";
import { Context } from "effect";

/**
 * Where memories are kept, each with every state it was in. Each write records who made it in the activity log, in
 * the same write, and `source` is the turn it was made in, when it was made in one.
 */
export interface Interface {
  /** Adds a memory with its first version. A duplicate id is a defect. */
  readonly remember: (
    memory: Memory,
    source: MemorySource | undefined,
    by: Attribution,
  ) => Effect.Effect<void, ProjectNotFound>;
  /**
   * Gives a memory a new text, as a new version, in the project it is in, forgotten or not. `origins` are the new
   * text's: the old one's go with it, and so does your word that it was correct. Answers the memory.
   */
  readonly edit: (
    memoryId: MemoryId,
    text: Memory["text"],
    origins: Origins | undefined,
    source: MemorySource | undefined,
    by: Attribution,
  ) => Effect.Effect<Memory, MemoryNotFound>;
  /**
   * Marks a memory forgotten: no thread reads it, and it keeps its text and versions, so `unforget` brings it back.
   * Answers the memory. One forgotten already answers as it is, with nothing recorded.
   */
  readonly forget: (memoryId: MemoryId, by: Attribution) => Effect.Effect<Memory, MemoryNotFound>;
  /** Brings a forgotten memory back. Answers the memory. One that isn't forgotten answers as it is, with nothing recorded. */
  readonly unforget: (memoryId: MemoryId, by: Attribution) => Effect.Effect<Memory, MemoryNotFound>;
  /**
   * Marks a memory correct, by your word, or takes that back. Its text, origins and versions stay. Answers the memory.
   * One that stands so already answers as it is, with nothing recorded.
   */
  readonly check: (
    memoryId: MemoryId,
    isCorrect: boolean,
    by: Attribution,
  ) => Effect.Effect<Memory, MemoryNotFound>;
  /**
   * Deletes a memory and all its versions for good, forgotten or not, and blanks its text in each approval that
   * asked before a Remember call, which keeps who decided it and when: what it said is in no memory or approval row
   * after. Answers the memory as it was.
   */
  readonly delete: (memoryId: MemoryId, by: Attribution) => Effect.Effect<Memory, MemoryNotFound>;
  /**
   * What a thread reads: the memories of its project, when it is in one, and the global ones, without the forgotten.
   * Oldest first.
   */
  readonly readableIn: (projectId: ProjectId | undefined) => Effect.Effect<ReadonlyArray<Memory>>;
  /** Every memory, the forgotten too, oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Memory>>;
  /** The state each memory is in, but the forgotten ones, newest first: what it says, and who made it say so and when. */
  readonly remembered: Effect.Effect<ReadonlyArray<MemoryState>>;
  /** The state each forgotten memory is in, the last forgotten first. */
  readonly forgotten: Effect.Effect<ReadonlyArray<MemoryState>>;
  /** The states a memory was in, newest first. */
  readonly versions: (
    memoryId: MemoryId,
  ) => Effect.Effect<ReadonlyArray<MemoryVersion>, MemoryNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/MemoryStore") {}

export * as MemoryStore from "./memory-store.ts";
