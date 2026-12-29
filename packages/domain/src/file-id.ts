import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Text } from "./text.ts";

/** In a file of their own, as an origin names a file, and files are sent in threads, which name origins. */
export const FileId = PrefixedId("fil", "FileId");

export type FileId = typeof FileId.Type;

/** A file's name as it came, on one line. */
export const FileName = Text.check(Schema.isMaxLength(200));
