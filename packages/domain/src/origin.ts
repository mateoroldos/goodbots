import type { DateTime } from "effect";
import { Schema } from "effect";
import { FileId, FileName } from "./file-id.ts";
import { Text } from "./text.ts";
import { WebUrl } from "./web.ts";

/** Where text from outside goodbots came from. */
export const Origin = Schema.TaggedUnion({
  /** A web page, by the address asked for. */
  Page: { url: WebUrl },
  /** What any other tool that reaches outside answered: a search, a mail, a page that couldn't be read. */
  Tool: { name: Schema.String },
  /** A file you sent: someone else may have written what is in it. */
  File: { fileId: FileId, name: FileName },
  /** An agent goodbots doesn't run, such as claude-code: goodbots can't know what it had read. */
  Client: { client: Text },
});

export type Origin = typeof Origin.Type;

/**
 * The outside text that may be behind a text goodbots keeps, such as a memory: it can carry someone else's
 * instructions. A text without origins is yours, or was written in a thread that held none.
 */
export const Origins = Schema.NonEmptyArray(Origin);

export type Origins = typeof Origins.Type;

/** The origins that mark a thread given a text: none once you said at `checkedAt` that the text is correct. */
export const marking = (origins: Origins | undefined, checkedAt: DateTime.Utc | undefined) =>
  checkedAt === undefined ? origins : undefined;
