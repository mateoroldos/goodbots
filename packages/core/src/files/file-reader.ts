import type { FileContent, FileRefused } from "@goodbots/domain/file";
import type { Effect } from "effect";
import { Context } from "effect";

/** What an agent gets of a file: what it is, and the pictures a model is shown. */
export interface Read {
  readonly content: FileContent;
  readonly pictures: ReadonlyArray<Uint8Array>;
}

/** Turns a file into what any model can take. The bytes say what a file is, never its name. */
export interface Interface {
  readonly read: (bytes: Uint8Array) => Effect.Effect<Read, FileRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/FileReader") {}

export * as FileReader from "./file-reader.ts";
