import { command } from "$app/server";
import { Files } from "@goodbots/core/files";
import { FileContent, FileId } from "@goodbots/domain/file";
import { Effect, Schema } from "effect";
import { whyNotAdded } from "#lib/files/why-not-added.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";

const Outcome = Schema.TaggedUnion({
  Added: { id: FileId, isPicture: Schema.Boolean },
  /** Why it wasn't, and what to do. */
  Refused: { why: Schema.String },
});

/** Reads and keeps a file for a message you are writing. */
export const addFile = command(Schema.toStandardSchemaV1(Schema.File), async (file) => {
  const bytes = await file.bytes();

  return CoreRuntime.run(
    Files.Service.use((files) => files.add(file.name, bytes)).pipe(
      Effect.map(({ id, content }) =>
        Outcome.cases.Added.make({ id, isPicture: FileContent.guards.Picture(content) }),
      ),
      Effect.catchTag("FileRefused", ({ why }) =>
        Effect.succeed(Outcome.cases.Refused.make({ why: whyNotAdded(file.name, why) })),
      ),
    ),
  );
});
