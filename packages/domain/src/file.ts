import { Schema } from "effect";
import { FileId, FileName } from "./file-id.ts";
import { ThreadId } from "./thread.ts";

export { FileId };

/** The most bytes of one file: what Telegram lets a bot download. */
export const maxFileBytes = 20 * 1024 * 1024;

/** The most files one message holds. */
export const maxFiles = 10;

/** What goodbots made of a file, which is what an agent gets of it. */
export const FileContent = Schema.TaggedUnion({
  /** A picture, made small enough for a model. */
  Picture: {
    mediaType: Schema.Literals(["image/jpeg", "image/webp"]),
    width: Schema.Int,
    height: Schema.Int,
  },
  /** Text, such as a note, a CSV or code, of this many characters. */
  Text: { chars: Schema.Int },
});

export type FileContent = typeof FileContent.Type;

/** A file you gave an agent. */
export const StoredFile = Schema.Struct({
  id: FileId,
  /** The thread it was sent in; none until you send it. */
  threadId: Schema.optionalKey(ThreadId),
  name: FileName,
  /** The bytes of the file as it came. */
  size: Schema.Int,
  content: FileContent,
  createdAt: Schema.DateTimeUtcFromString,
});

export type StoredFile = typeof StoredFile.Type;

export class FileNotFound extends Schema.TaggedError<
  FileNotFound,
  { readonly brand: unique symbol }
>()("FileNotFound", { fileId: FileId }, { httpApiStatus: 404 }) {}

/** goodbots doesn't take the file, so nothing of it is kept. */
export class FileRefused extends Schema.TaggedError<
  FileRefused,
  { readonly brand: unique symbol }
>()(
  "FileRefused",
  {
    /** `heavy`: small, but too much work to read. `format`: a kind of picture this machine can't open, such as HEIC. `unknown`: no kind goodbots reads. */
    why: Schema.Literals(["empty", "big", "heavy", "broken", "format", "unknown"]),
  },
  { httpApiStatus: 422 },
) {}
