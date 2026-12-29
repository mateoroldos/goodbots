import type { Attribution } from "@goodbots/domain/activity";
import type { FileId, FileNotFound, StoredFile } from "@goodbots/domain/file";
import type { ThreadId } from "@goodbots/domain/thread";
import type { DateTime, Effect } from "effect";
import { Context } from "effect";
import type { FileReader } from "./file-reader.ts";

/**
 * Where files are kept, their bytes included: nothing else reads, writes or deletes those. Sending a message gives its
 * files their thread, in `ThreadStore`'s same write.
 */
export interface Interface {
  /** Keeps the file as it came, and what an agent gets of it. A duplicate id is a defect. */
  readonly add: (
    file: StoredFile,
    original: Uint8Array,
    read: Pick<FileReader.Read, "pictures" | "text">,
  ) => Effect.Effect<void>;
  readonly get: (fileId: FileId) => Effect.Effect<StoredFile, FileNotFound>;
  /** The file as it came. */
  readonly original: (fileId: FileId) => Effect.Effect<Uint8Array, FileNotFound>;
  /** One of the pictures a model is shown, counted from 0. */
  readonly picture: (fileId: FileId, at: number) => Effect.Effect<Uint8Array, FileNotFound>;
  /** Its text, whole. */
  readonly text: (fileId: FileId) => Effect.Effect<string, FileNotFound>;
  /** Every file you sent, the last first. */
  readonly sent: Effect.Effect<ReadonlyArray<StoredFile>>;
  /** The files sent in `threadId`, the first first. */
  readonly sentIn: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<StoredFile>>;
  /**
   * Deletes a file for good, with its text, also where `ReadFile` answered with it in the thread. The message it was
   * sent in keeps its name, and what the agent wrote stays.
   */
  readonly delete: (fileId: FileId, by: Attribution) => Effect.Effect<void, FileNotFound>;
  /** Deletes for good the files added before `before` and never sent. */
  readonly dropUnsent: (before: DateTime.Utc) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/FileStore") {}

export * as FileStore from "./file-store.ts";
