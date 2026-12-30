import { Schema } from "effect";
import { ActivityId, Actor } from "./activity.ts";
import { MemoryId, MemorySource, MemoryText } from "./memory.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";

/**
 * One state a memory was in, from the change that gave it this text and project until the next: who made the change,
 * and in which turn, when it was made in one. Its id is the id of the activity that records the change.
 */
export const MemoryVersion = Schema.Struct({
  id: ActivityId,
  memoryId: MemoryId,
  projectId: Schema.optionalKey(ProjectId),
  text: MemoryText,
  origins: Schema.optionalKey(Origins),
  author: Actor,
  source: Schema.optionalKey(MemorySource),
  createdAt: Schema.DateTimeUtcFromString,
});

export type MemoryVersion = typeof MemoryVersion.Type;

/** The state a memory is in: its newest version, and when you said it is correct, while you stand by that. */
export const MemoryState = Schema.Struct({
  ...MemoryVersion.fields,
  checkedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
});

export type MemoryState = typeof MemoryState.Type;
