import { Schema } from "effect";
import { CommitId } from "./thread.ts";

/** One saved state of the workspace that changed a file: who saved it, when, and why in their words. */
export const Version = Schema.Struct({
  id: CommitId,
  author: Schema.String,
  at: Schema.DateTimeUtcFromString,
  message: Schema.String,
});

export type Version = typeof Version.Type;

/** What goodbots calls a version that holds an edit, made here or in another program: neither says what it changed. */
export const editMessages = { here: "Edited", outside: "Edited outside goodbots" } as const;

/** A file's versions, newest first, a page at a time. */
export interface VersionPage {
  readonly versions: ReadonlyArray<Version>;
  /** Whether older versions follow the last one here. */
  readonly hasMore: boolean;
}

/** A run of words a version kept, added or removed. */
export interface Change {
  readonly kind: "same" | "added" | "removed";
  readonly text: string;
}

/**
 * What a version changed in a file, against the version before it: each part of the file that changed, as its lines,
 * each line as the runs of words kept, added and removed. A first version adds every line.
 */
export interface VersionDiff {
  readonly parts: ReadonlyArray<ReadonlyArray<ReadonlyArray<Change>>>;
}

/** No version with this id changed the file. */
export class VersionNotFound extends Schema.TaggedError<
  VersionNotFound,
  { readonly brand: unique symbol }
>()("VersionNotFound", { versionId: CommitId }, { httpApiStatus: 404 }) {}

/** History can't save a version as the workspace stands: `reason` says what to do about it. */
export class SaveRefused extends Schema.TaggedError<
  SaveRefused,
  { readonly brand: unique symbol }
>()("SaveRefused", { reason: Schema.String }, { httpApiStatus: 409 }) {}
