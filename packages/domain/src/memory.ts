import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export const MemoryId = PrefixedId("mem", "MemoryId");

export type MemoryId = typeof MemoryId.Type;

/** What a memory says: one fact, short enough that many fit in a prompt. */
export const MemoryText = Text.check(Schema.isMaxLength(500));

/** Where a memory was made or changed: the turn of a thread. */
export const MemorySource = Schema.Struct({
  threadId: ThreadId,
  turnId: TurnId,
});

export type MemorySource = typeof MemorySource.Type;

/**
 * A fact an agent keeps between threads. It belongs to one project, whose threads read it, or to none: then it is
 * global, and every thread reads it. A forgotten memory is kept with every state it was in, and no thread reads it
 * until it is brought back.
 */
export const Memory = Schema.Struct({
  id: MemoryId,
  projectId: Schema.optionalKey(ProjectId),
  text: MemoryText,
  /** The outside text that may be behind what it says. */
  origins: Schema.optionalKey(Origins),
  /** When you said it is correct, while you stand by that: its origins then mark no thread it is given to. */
  checkedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
  createdAt: Schema.DateTimeUtcFromString,
  updatedAt: Schema.DateTimeUtcFromString,
  /** When it was forgotten, while it is. */
  forgottenAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
});

export type Memory = typeof Memory.Type;

export class MemoryNotFound extends Schema.TaggedError<
  MemoryNotFound,
  { readonly brand: unique symbol }
>()("MemoryNotFound", { memoryId: MemoryId }, { httpApiStatus: 404 }) {}
