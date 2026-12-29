import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import { Files } from "@goodbots/core/files";
import { AgentId } from "@goodbots/domain/agent";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import type { StoredFile } from "@goodbots/domain/file";
import { FileContent, FileId } from "@goodbots/domain/file";
import { DateTime, Effect, Schema } from "effect";
import { noteOf } from "#lib/files/note-of.ts";
import { whyNotAdded } from "#lib/files/why-not-added.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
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

/** A file you sent, as the Files page shows it. */
export interface FileView {
  readonly id: string;
  readonly name: string;
  readonly isPicture: boolean;
  /** What is worth knowing of it, such as how many pages it has. */
  readonly note: string | undefined;
  /** In bytes. */
  readonly size: number;
  readonly at: string;
  /** The thread it was sent in, and that thread's project when it has one. */
  readonly thread: { readonly id: string; readonly title: string };
  readonly project: { readonly id: string; readonly title: string } | undefined;
}

/** Every file you sent, the last first. */
export const listFiles = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const files = yield* Files.Service.use((files) => files.sent);
      const projects = yield* Projects.Service.use((projects) => projects.list);

      const viewed = Effect.fnUntraced(function* ({
        id,
        name,
        size,
        content,
        createdAt,
        threadId,
      }: StoredFile) {
        const thread = yield* Effect.flatMap(Effect.fromNullishOr(threadId), threads.get);
        const project = projects.find(({ id }) => id === thread.projectId);

        return {
          id,
          name: readable(name),
          isPicture: FileContent.guards.Picture(content),
          note: noteOf(content),
          size,
          at: DateTime.formatIso(createdAt),
          thread: { id: thread.id, title: readable(thread.title) },
          project: project && { id: project.id, title: readable(project.title) },
        } satisfies FileView;
      });

      return yield* Effect.forEach(files, viewed);
    }).pipe(Effect.orDie),
  ),
);

/** Deletes a file and its text for good. */
export const deleteFile = command(Schema.toStandardSchemaV1(FileId), async (fileId) => {
  const { threadId } = await CoreRuntime.run(
    Files.Service.use((files) => Effect.tap(files.get(fileId), files.delete(fileId))),
    () => error(404, "This file was deleted already."),
  );

  await listFiles().refresh();

  if (threadId !== undefined) {
    await conversation(threadId).refresh();
  }
});
