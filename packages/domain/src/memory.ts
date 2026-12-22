import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { ProjectId } from "./project.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";
import { WebUrl } from "./web.ts";

export const MemoryId = PrefixedId("mem", "MemoryId");

export type MemoryId = typeof MemoryId.Type;

/** What a memory says: one fact, short enough that many fit in a prompt. */
export const MemoryText = Text.check(Schema.isMaxLength(500));

/**
 * Where a memory was made or changed: the turn of a thread. `fromWeb` is there when that turn had read web text
 * before it made the memory, so that text may have asked for it: the addresses of the pages it read, empty when it
 * only searched.
 */
export const MemorySource = Schema.Struct({
  threadId: ThreadId,
  turnId: TurnId,
  fromWeb: Schema.optionalKey(Schema.Array(WebUrl)),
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
