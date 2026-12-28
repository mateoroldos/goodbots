import { Schema } from "effect";
import { MemoryId } from "./memory.ts";
import { Origins } from "./origin.ts";

/** A text kept in goodbots that a thread was given, with the outside text that may be behind it: the thread holds that too. */
export const Given = Schema.TaggedUnion({
  /** A memory the thread reads. */
  Memory: { memoryId: MemoryId, origins: Origins },
  /** The status of the thread's project. */
  Status: { origins: Origins },
  /** What the thread's schedule asks. */
  Schedule: { origins: Origins },
});

export type Given = typeof Given.Type;

/** What a thread was given that has outside text behind it. */
export const AllGiven = Schema.NonEmptyArray(Given);

export type AllGiven = typeof AllGiven.Type;
