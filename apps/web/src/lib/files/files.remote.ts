import { error } from "@sveltejs/kit";
import { command } from "$app/server";
import { Files } from "@goodbots/core/files";
import { AgentId } from "@goodbots/domain/agent";
import { FileContent, FileId } from "@goodbots/domain/file";
import { Effect, Schema } from "effect";
import { noteOf } from "#lib/files/note-of.ts";
import { whyNotAdded } from "#lib/files/why-not-added.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { conversation } from "#lib/threads/threads.remote.ts";

const Outcome = Schema.TaggedUnion({
  Added: { id: FileId, isPicture: Schema.Boolean, note: Schema.optional(Schema.String) },
  /** Why it wasn't, and what to do. */
  Refused: { why: Schema.String },
});

const FileForAgent = Schema.Struct({ file: Schema.File, agentId: Schema.optional(AgentId) });

/** Reads and keeps a file for a message you are writing to an agent. */
export const addFile = command(
  Schema.toStandardSchemaV1(FileForAgent),
  async ({ file, agentId }) => {
    const bytes = await file.bytes();

    return CoreRuntime.run(
      Files.Service.use((files) => files.add(file.name, bytes, agentId)).pipe(
        Effect.map(({ id, content }) =>
          Outcome.cases.Added.make({
            id,
            isPicture: FileContent.guards.Picture(content),
            note: noteOf(content),
          }),
        ),
        Effect.catchTag("FileRefused", ({ why }) =>
          Effect.succeed(Outcome.cases.Refused.make({ why: whyNotAdded(file.name, why) })),
        ),
      ),
    );
  },
);

/** Deletes a file and its text for good. */
export const deleteFile = command(Schema.toStandardSchemaV1(FileId), async (fileId) => {
  const { threadId } = await CoreRuntime.run(
    Files.Service.use((files) => Effect.tap(files.get(fileId), files.delete(fileId))),
    () => error(404, "This file was deleted already."),
  );

  if (threadId !== undefined) {
    await conversation(threadId).refresh();
  }
});
