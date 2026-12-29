import { FileId, maxFiles } from "@goodbots/domain/file";
import { Schema } from "effect";

/** What a message of yours holds: words without the spaces around them, files or both, as `isSomething` checks. */
export const sent = {
  text: Schema.Trim,
  // A form's input holds no readonly array.
  files: Schema.optionalKey(
    Schema.mutable(Schema.Array(FileId)).check(
      Schema.isMaxLength(maxFiles, { message: `A message holds ${maxFiles} files at most.` }),
    ),
  ),
};

export const isSomething = Schema.makeFilter<{
  readonly text: string;
  readonly files?: ReadonlyArray<FileId>;
}>(({ text, files = [] }) =>
  text === "" && files.length === 0 ? { path: ["text"], issue: "Write a message." } : undefined,
);
