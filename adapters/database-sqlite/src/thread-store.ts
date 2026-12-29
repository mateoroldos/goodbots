import { ThreadStore } from "@goodbots/core/thread-store";
import { Results } from "@goodbots/core/results";
import type { Attribution } from "@goodbots/domain/activity";
import { threadNamed, threadStarted } from "@goodbots/domain/activity";
import { FileNotFound } from "@goodbots/domain/file";
import { filesOf, Message, MessageIdTaken, textOf } from "@goodbots/domain/message";
import type { MessageId, ToolResultPart } from "@goodbots/domain/message";
import type { ProjectId } from "@goodbots/domain/project";
import { Thread, ThreadId, ThreadNotFound } from "@goodbots/domain/thread";
import {
  Event,
  Trigger,
  Turn,
  turnFailsOnlyWhenFailed,
  TurnConflict,
  TurnId,
  TurnNotFound,
  next,
  unfinishedStatuses,
} from "@goodbots/domain/turn";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  ne,
  notExists,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { Array, DateTime, Effect, Equal, Layer, Option, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { dropDeleted, messageFromRow, messagesIn, messageToRow } from "./message-rows.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { channelTold, file, message, thread, turn } from "./schema.ts";

const threadToRow = Schema.encodeEffect(Thread);

const threadFromRow = Schema.decodeUnknownEffect(Thread);

/** A turn row: the domain turn with its trigger as JSON text. */
const TurnRow = Schema.Struct({ ...Turn.fields, trigger: Schema.fromJsonString(Trigger) }).check(
  turnFailsOnlyWhenFailed,
);

const turnToRow = Schema.encodeEffect(TurnRow);

const turnFromRow = Schema.decodeUnknownEffect(TurnRow);

const fileIdsOf = (message: Message) => Array.map(filesOf(message), ({ fileId }) => fileId);

export const layer = Layer.effect(
  ThreadStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const isStored = (threadId: ThreadId) =>
      database
        .select({ id: thread.id })
        .from(thread)
        .where(eq(thread.id, threadId))
        .pipe(Effect.orDie, Effect.map(Array.isReadonlyArrayNonEmpty));

    const requireThread = (threadId: ThreadId) =>
      Effect.flatMap(isStored(threadId), (found) =>
        found ? Effect.void : Effect.fail(new ThreadNotFound({ threadId })),
      );

    const add = Effect.fn("ThreadStore.add")(function* (value: Thread, by: Attribution) {
      const row = yield* threadToRow(value).pipe(Effect.orDie);
      const { projectId } = value;

      yield* write(
        threadStarted(value, by),
        Effect.gen(function* () {
          if (projectId !== undefined) {
            yield* requireProject(database, projectId);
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

    const rename = Effect.fn("ThreadStore.rename")(function* (
      threadId: ThreadId,
      title: string,
      at: DateTime.Utc,
      by: Attribution,
    ) {
      const stored = yield* get(threadId);

      const named = Thread.make({ ...stored, title, named: "you" });

      // The title it has already is no change to record, but it is yours from now on.
      const kept = database
        .update(thread)
        .set({ title, named: "you" })
        .where(eq(thread.id, threadId))
        .pipe(Effect.orDie);

      yield* stored.title === title ? kept : write(threadNamed(named, title, at, by), kept);

      return named;
    });

    const name = Effect.fn("ThreadStore.name")(function* (
      threadId: ThreadId,
      title: string,
      at: DateTime.Utc,
      by: Attribution,
    ) {
      const stored = yield* get(threadId);
      const named = Thread.make({ ...stored, title, named: "model" });

      // Checked in the write itself, so a rename that lands meanwhile stays.
      const written = yield* write(
        threadNamed(named, title, at, by),
        database
          .update(thread)
          .set({ title, named: "model" })
          .where(and(eq(thread.id, threadId), eq(thread.named, "message")))
          .returning({ id: thread.id })
          .pipe(
            Effect.orDie,
            Effect.filterOrFail(Array.isReadonlyArrayNonEmpty, () => "named"),
          ),
      ).pipe(Effect.option);

      return Option.as(written, named);
    });

    /** Leaves out a schedule's run until you write in it. */
    const isYours = or(
      isNull(thread.scheduleId),
      exists(
        database
          .select({ id: message.id })
          .from(message)
          .where(
            and(
              eq(message.threadId, thread.id),
              eq(sql`json_extract(${message.author}, '$._tag')`, "You"),
            ),
          ),
      ),
    );

    const list = Effect.gen(function* () {
      // A thread takes its first message's id, which follows the page's clock; the server's time orders them.
      const rows = yield* database
        .select()
        .from(thread)
        .where(isYours)
        .orderBy(desc(thread.createdAt), desc(thread.id));

      return yield* Effect.forEach(rows, (row) => threadFromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ThreadStore.list"));

    /** A file can be deleted while its agent reads it. */
    const dropDeletedFrom = (written: Message) =>
      Results.holdsReading(written) ? dropDeleted(database, written.threadId) : Effect.void;

    const append = Effect.fn("ThreadStore.append")(function* (value: Message) {
      const row = yield* messageToRow(value).pipe(Effect.orDie);

      yield* database
        .transaction(() =>
          Effect.gen(function* () {
            yield* requireThread(value.threadId);
            yield* database.insert(message).values(row).pipe(Effect.orDie);
            yield* dropDeletedFrom(value);
          }),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    const answer = Effect.fn("ThreadStore.answer")(function* (
      messageId: MessageId,
      results: ReadonlyArray<ToolResultPart>,
    ) {
      yield* database.transaction(() =>
        Effect.gen(function* () {
          const [row] = yield* database.select().from(message).where(eq(message.id, messageId));
          const stored = yield* messageFromRow(withoutNulls(yield* Effect.fromNullishOr(row)));

          const answered = Message.make({ ...stored, parts: [...stored.parts, ...results] });
          const { parts } = yield* messageToRow(answered);

          yield* database.update(message).set({ parts }).where(eq(message.id, messageId));

          yield* dropDeletedFrom(answered);
        }),
      );
    }, Effect.orDie);

    const history = Effect.fn("ThreadStore.history")(function* (threadId: ThreadId) {
      yield* requireThread(threadId);

      return yield* messagesIn(database, threadId);
    });

    /** Your message as stored under its id, if it is: sent again, it answers as stored; reused for another, it fails. */
    const storedAs = (yours: Message) =>
      Effect.gen(function* () {
        const [stored] = yield* database
          .select()
          .from(message)
          .where(eq(message.id, yours.id))
          .pipe(Effect.orDie);

        if (stored === undefined) {
          return Option.none<Message>();
        }

        const first = yield* messageFromRow(withoutNulls(stored)).pipe(Effect.orDie);

        const same =
          first.threadId === yours.threadId &&
          Equal.equals(first.author, yours.author) &&
          textOf(first) === textOf(yours) &&
          Equal.equals(fileIdsOf(first), fileIdsOf(yours));

        return same ? Option.some(first) : yield* new MessageIdTaken({ messageId: yours.id });
      });

    /** Stores your message, and the thread its files are sent in. A file can go, or be sent elsewhere, until then. */
    const keep = Effect.fnUntraced(function* (yours: Message) {
      const row = yield* messageToRow(yours).pipe(Effect.orDie);
      const fileIds = fileIdsOf(yours);

      yield* database.insert(message).values(row).pipe(Effect.orDie);

      const taken = yield* database
        .update(file)
        .set({ threadId: yours.threadId })
        .where(
          and(
            inArray(file.id, fileIds),
            isNull(file.expired),
            or(isNull(file.threadId), eq(file.threadId, yours.threadId)),
          ),
        )
        .returning({ id: file.id })
        .pipe(Effect.orDie);

      const missing = fileIds.find((fileId) => !taken.some(({ id }) => id === fileId));

      if (missing !== undefined) {
        return yield* new FileNotFound({ fileId: missing });
      }
    });

    const queue = Effect.fn("ThreadStore.queue")(function* (value: Turn, yours: Message) {
      const turnRow = yield* turnToRow(value).pipe(Effect.orDie);

      return yield* database
        .transaction(() =>
          Effect.gen(function* () {
            yield* requireThread(value.threadId);

            const stored = yield* storedAs(yours);

            if (Option.isSome(stored)) {
              return stored.value;
            }

            yield* database.insert(turn).values(turnRow).pipe(Effect.orDie);
            yield* keep(yours);

            return yours;
          }),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    const join = Effect.fn("ThreadStore.join")(function* (yours: Message) {
      return yield* database
        .transaction(() =>
          Effect.gen(function* () {
            yield* requireThread(yours.threadId);

            const stored = yield* storedAs(yours);

            if (Option.isSome(stored)) {
              return stored.value;
            }

            yield* keep(yours);

            return yours;
          }),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    const take = Effect.fn("ThreadStore.take")(function* (threadId: ThreadId, turnId: TurnId) {
      return yield* database.transaction(() =>
        Effect.gen(function* () {
          const open = yield* database
            .select({ id: turn.id, status: turn.status })
            .from(turn)
            .where(and(eq(turn.threadId, threadId), inArray(turn.status, unfinishedStatuses)));

          const queued = Array.map(
            Array.filter(open, ({ status }) => status === "queued"),
            ({ id }) => id,
          );

          const taker =
            open.find(({ status }) => status !== "queued") ?? open.find(({ id }) => id === turnId);

          if (taker === undefined || !Array.isReadonlyArrayNonEmpty(queued)) {
            return Option.none();
          }

          const rows = yield* database
            .select({ id: message.id, turnId: message.turnId, createdAt: message.createdAt })
            .from(message)
            .where(eq(message.threadId, threadId))
            .orderBy(asc(message.createdAt), asc(message.id));

          const isQueued = ({ turnId }: (typeof rows)[number]) => Array.contains(queued, turnId);
          const unread = Array.filter(rows, isQueued);
          const isInPlace = Array.every(Array.takeRight(rows, unread.length), isQueued);

          // A step is stored when it ends: a message sent while it ran has an earlier time, though the step never read it.
          const lastRead = isInPlace
            ? Option.none()
            : Array.findLast(rows, (row) => !isQueued(row));

          yield* Effect.forEach(unread, ({ id, createdAt }, i) =>
            database
              .update(message)
              .set({
                turnId: taker.id,
                createdAt: Option.match(lastRead, {
                  onNone: () => createdAt,
                  onSome: (last) =>
                    DateTime.formatIso(
                      DateTime.add(DateTime.makeUnsafe(last.createdAt), { milliseconds: i + 1 }),
                    ),
                }),
              })
              .where(eq(message.id, id)),
          );

          yield* database.delete(turn).where(and(inArray(turn.id, queued), ne(turn.id, taker.id)));

          return Option.some(TurnId.make(taker.id));
        }),
      );
    }, Effect.orDie);

    const advance = Effect.fn("ThreadStore.advance")(function* (turnId: TurnId, event: Event) {
      const updatedAt = yield* DateTime.now;

      return yield* database
        .transaction(() =>
          Effect.gen(function* () {
            const [row] = yield* database
              .select()
              .from(turn)
              .where(eq(turn.id, turnId))
              .pipe(Effect.orDie);

            if (row === undefined) {
              return yield* new TurnNotFound({ turnId });
            }

            const current = yield* turnFromRow(withoutNulls(row)).pipe(Effect.orDie);

            const conflict = new TurnConflict({
              turnId,
              status: current.status,
              event: event._tag,
            });

            const status = yield* Effect.fromOption(next(current.status, event)).pipe(
              Effect.mapError(() => conflict),
            );

            // A turn that goes on without a version drops the one it went on with before.
            const held = Event.guards.Start(event)
              ? { ...current, ...Struct.omit(event, ["_tag"]) }
              : Event.guards.Resume(event)
                ? { ...Struct.omit(current, ["resumedOn"]), ...Struct.omit(event, ["_tag"]) }
                : Event.guards.TryAgain(event)
                  ? Struct.omit(current, ["failure", "failureDetail", "startedOn", "resumedOn"])
                  : current;

            const base = { ...held, status, updatedAt };

            const moved = Event.guards.Fail(event)
              ? Option.match(Option.fromUndefinedOr(event.detail), {
                  onNone: () => Turn.make({ ...base, failure: event.reason }),
                  onSome: (detail) =>
                    Turn.make({ ...base, failure: event.reason, failureDetail: detail }),
                })
              : Turn.make(base);

            const changes = yield* turnToRow(moved).pipe(Effect.orDie);

            const updated = yield* database
              .update(turn)
              .set({
                status: changes.status,
                failure: changes.failure ?? null,
                failureDetail: changes.failureDetail ?? null,
                startedOn: changes.startedOn ?? null,
                resumedOn: changes.resumedOn ?? null,
                updatedAt: changes.updatedAt,
              })
              .where(and(eq(turn.id, turnId), eq(turn.status, current.status)))
              .returning({ id: turn.id })
              .pipe(Effect.orDie);

            if (!Array.isReadonlyArrayNonEmpty(updated)) {
              return yield* conflict;
            }

            // A channel told that it failed is owed how it ends now.
            if (Event.guards.TryAgain(event)) {
              yield* database
                .delete(channelTold)
                .where(eq(channelTold.topic, turnId))
                .pipe(Effect.orDie);
            }

            return moved;
          }),
        )
        .pipe(Effect.catchTag("SqlError", Effect.die));
    });

    const turns = Effect.fn("ThreadStore.turns")(function* (threadId: ThreadId) {
      yield* requireThread(threadId);

      const rows = yield* database
        .select()
        .from(turn)
        .where(eq(turn.threadId, threadId))
        .orderBy(asc(turn.id))
        .pipe(Effect.orDie);

      return yield* Effect.forEach(rows, (row) => turnFromRow(withoutNulls(row))).pipe(
        Effect.orDie,
      );
    });

    const unfinished = Effect.gen(function* () {
      const rows = yield* database
        .select()
        .from(turn)
        .where(inArray(turn.status, unfinishedStatuses))
        .orderBy(asc(turn.id));

      return yield* Effect.forEach(rows, (row) => turnFromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ThreadStore.unfinished"));

    const endedSince = Effect.fn("ThreadStore.endedSince")(function* (
      projectId: ProjectId,
      since: DateTime.Utc,
      except: TurnId | undefined,
    ) {
      const unfinishedIn = database
        .select({ threadId: turn.threadId })
        .from(turn)
        .where(inArray(turn.status, unfinishedStatuses));

      const ended = yield* database
        .selectDistinct({ threadId: turn.threadId })
        .from(turn)
        .innerJoin(thread, eq(thread.id, turn.threadId))
        .where(
          and(
            eq(thread.projectId, projectId),
            isYours,
            gt(turn.updatedAt, DateTime.formatIso(since)),
            except && ne(turn.id, except),
            notInArray(turn.threadId, unfinishedIn),
          ),
        );

      return ended.length;
    }, Effect.orDie);

    const later = alias(turn, "later");

    /** Whether a turn is its thread's last. */
    const isLast = notExists(
      database
        .select({ id: later.id })
        .from(later)
        .where(and(eq(later.threadId, turn.threadId), gt(later.id, turn.id))),
    );

    const failed = Effect.gen(function* () {
      const rows = yield* database
        .select({ threadId: turn.threadId })
        .from(turn)
        .where(and(eq(turn.status, "failed"), isLast))
        .orderBy(asc(turn.id));

      return Array.map(rows, ({ threadId }) => ThreadId.make(threadId));
    }).pipe(Effect.orDie, Effect.withSpan("ThreadStore.failed"));

    const lastTurns = Effect.fn("ThreadStore.lastTurns")(function* (
      projectId: ProjectId,
      since: DateTime.Utc,
    ) {
      const rows = yield* database
        .select({ thread, turn })
        .from(turn)
        .innerJoin(thread, eq(thread.id, turn.threadId))
        .where(
          and(
            eq(thread.projectId, projectId),
            gt(turn.updatedAt, DateTime.formatIso(since)),
            isLast,
          ),
        )
        .orderBy(asc(turn.id));

      return yield* Effect.forEach(rows, (row) =>
        Effect.all({
          thread: threadFromRow(withoutNulls(row.thread)),
          turn: turnFromRow(withoutNulls(row.turn)),
        }),
      );
    }, Effect.orDie);

    return ThreadStore.Service.of({
      add,
      get,
      rename,
      name,
      list,
      append,
      join,
      answer,
      history,
      queue,
      take,
      advance,
      unfinished,
      endedSince,
      failed,
      lastTurns,
      turns,
    });
  }),
);

export * as SqliteThreadStore from "./thread-store.ts";
