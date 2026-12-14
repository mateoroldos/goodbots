import { ThreadStore } from "@goodbots/core/thread-store";
import type { Attribution } from "@goodbots/domain/activity";
import { threadStarted } from "@goodbots/domain/activity";
import { Author, Message, Part } from "@goodbots/domain/message";
import { ProjectNotFound } from "@goodbots/domain/project";
import type { ThreadId } from "@goodbots/domain/thread";
import { Thread, ThreadNotFound } from "@goodbots/domain/thread";
import { asc, desc, eq } from "drizzle-orm";
import { Array, Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { message, project, thread } from "./schema.ts";

const threadToRow = Schema.encodeEffect(Thread);

const threadFromRow = Schema.decodeUnknownEffect(Thread);

/** A message row: the domain message with its author and parts as JSON text. */
const MessageRow = Schema.Struct({
  ...Message.fields,
  author: Schema.fromJsonString(Author),
  parts: Schema.fromJsonString(Schema.Array(Part)),
});

const messageToRow = Schema.encodeEffect(MessageRow);

const messageFromRow = Schema.decodeUnknownEffect(MessageRow);

export const layer = Layer.effect(
  ThreadStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;

    const exists = (threadId: ThreadId) =>
      database
        .select({ id: thread.id })
        .from(thread)
        .where(eq(thread.id, threadId))
        .pipe(Effect.orDie, Effect.map(Array.isReadonlyArrayNonEmpty));

    const requireThread = (threadId: ThreadId) =>
      Effect.flatMap(exists(threadId), (found) =>
        found ? Effect.void : Effect.fail(new ThreadNotFound({ threadId })),
      );

    const add = Effect.fn("ThreadStore.add")(function* (value: Thread, by: Attribution) {
      const row = yield* threadToRow(value).pipe(Effect.orDie);
      const { projectId } = value;

      yield* SqliteActivityLog.write(
        database,
        threadStarted(value, by),
        Effect.gen(function* () {
          if (projectId !== undefined) {
            const found = yield* database
              .select({ id: project.id })
              .from(project)
              .where(eq(project.id, projectId))
              .pipe(Effect.orDie);

            if (!Array.isReadonlyArrayNonEmpty(found)) {
              return yield* new ProjectNotFound({ projectId });
            }
          }

          yield* database.insert(thread).values(row).pipe(Effect.orDie);
        }),
      );
    });

    const get = Effect.fn("ThreadStore.get")(function* (threadId: ThreadId) {
      const rows = yield* database
        .select()
        .from(thread)
        .where(eq(thread.id, threadId))
        .pipe(Effect.orDie);

      const [row] = rows;

      if (row === undefined) {
        return yield* new ThreadNotFound({ threadId });
      }

      return yield* threadFromRow(withoutNulls(row)).pipe(Effect.orDie);
    });

    const list = Effect.gen(function* () {
      const rows = yield* database.select().from(thread).orderBy(desc(thread.id));

      return yield* Effect.forEach(rows, (row) => threadFromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ThreadStore.list"));

    const append = Effect.fn("ThreadStore.append")(function* (value: Message) {
      const row = yield* messageToRow(value).pipe(Effect.orDie);

      yield* database
        .transaction(() =>
          Effect.andThen(
            requireThread(value.threadId),
            database.insert(message).values(row).pipe(Effect.orDie),
          ),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    const history = Effect.fn("ThreadStore.history")(function* (threadId: ThreadId) {
      yield* requireThread(threadId);

      const rows = yield* database
        .select()
        .from(message)
        .where(eq(message.threadId, threadId))
        .orderBy(asc(message.id))
        .pipe(Effect.orDie);

      return yield* Effect.forEach(rows, (row) => messageFromRow(row)).pipe(Effect.orDie);
    });

    return ThreadStore.Service.of({ add, get, list, append, history });
  }),
);

export * as SqliteThreadStore from "./thread-store.ts";
