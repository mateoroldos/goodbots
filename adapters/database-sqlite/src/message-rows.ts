import { Results } from "@goodbots/core/results";
import { Author, Message, Part, Usage } from "@goodbots/domain/message";
import type { ThreadId } from "@goodbots/domain/thread";
import { asc, eq } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { Array, Effect, Schema } from "effect";
import { withoutNulls } from "./rows.ts";
import { file, message } from "./schema.ts";

/** A message row: the domain message with its author, parts and usage as JSON text. */
const MessageRow = Schema.Struct({
  ...Message.fields,
  author: Schema.fromJsonString(Author),
  parts: Schema.fromJsonString(Schema.Array(Part)),
  usage: Schema.optionalKey(Schema.fromJsonString(Usage)),
});

export const messageToRow = Schema.encodeEffect(MessageRow);

export const messageFromRow = Schema.decodeUnknownEffect(MessageRow);

/** The messages of a thread, oldest first. */
export const messagesIn = Effect.fnUntraced(function* (
  database: EffectSQLiteBunDatabase,
  threadId: ThreadId,
) {
  const rows = yield* (
    database
      .select()
      .from(message)
      .where(eq(message.threadId, threadId))
      // The page names your messages, so their ids follow its clock; the server's time orders them.
      .orderBy(asc(message.createdAt), asc(message.id))
  );

  return yield* Effect.forEach(rows, (row) => messageFromRow(withoutNulls(row)));
}, Effect.orDie);

/**
 * Takes the text of deleted files out of the messages of a thread. For the write that deletes one, and for each that
 * stores what tools answered: a file can go while its agent reads it.
 */
export const dropDeleted = Effect.fnUntraced(function* (
  database: EffectSQLiteBunDatabase,
  threadId: ThreadId,
) {
  const stored = yield* messagesIn(database, threadId);

  const kept = yield* database
    .select({ id: file.id })
    .from(file)
    .where(eq(file.threadId, threadId));

  const cleaned = Results.withoutDeleted(stored, new Set(Array.map(kept, ({ id }) => id)));

  if (cleaned === stored) {
    return;
  }

  yield* Effect.forEach(Array.zip(stored, cleaned), ([before, after]) =>
    Effect.gen(function* () {
      const [{ parts: was }, { parts }] = yield* Effect.all([
        messageToRow(before),
        messageToRow(after),
      ]);

      if (parts !== was) {
        yield* database.update(message).set({ parts }).where(eq(message.id, after.id));
      }
    }),
  );
}, Effect.orDie);
