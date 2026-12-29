import type { FileContent, FileRefused } from "@goodbots/domain/file";
import type { Effect, Option } from "effect";
import { Context } from "effect";

/** What an agent gets of a file: what it is, the pictures a model is shown, and its text. */
export interface Read {
  readonly content: FileContent;
  readonly pictures: ReadonlyArray<Uint8Array>;
  /** Empty when it has none. */
  readonly text: string;
}

/** The sound of a file, and the kind it is. */
export interface Recording {
  readonly bytes: Uint8Array;
  readonly format: "flac" | "m4a" | "mp3" | "ogg" | "wav" | "webm";
}

/** Turns a file into what any model can take. The bytes say what a file is, never its name. */
export interface Interface {
  readonly read: (bytes: Uint8Array) => Effect.Effect<Read, FileRefused>;
  /** The recording in a file that is one: `read` can't tell what is said in it. */
  readonly recording: (bytes: Uint8Array) => Option.Option<Recording>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/FileReader") {}

export * as FileReader from "./file-reader.ts";
