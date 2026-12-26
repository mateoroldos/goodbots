import type { Topic } from "@goodbots/core/channel-store";
import { ChannelStore } from "@goodbots/core/channel-store";
import type { Attribution } from "@goodbots/domain/activity";
import { channelLinked, channelUnlinked } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import { ApprovalId } from "@goodbots/domain/approval";
import type {
  ChannelId,
  LinkedChat as LinkedChatType,
  Received as ReceivedType,
} from "@goodbots/domain/channel";
import { LinkedChat, PostId, Received } from "@goodbots/domain/channel";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId, unfinishedStatuses } from "@goodbots/domain/turn";
import { and, asc, eq, isNull, ne, notInArray, or } from "drizzle-orm";
import type { DateTime } from "effect";
import { Array, Data, Effect, Layer, Schema } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { withoutNulls } from "./rows.ts";
import { approval, channelLink, channelMessage, channelTold, message, turn } from "./schema.ts";

const toLink = Schema.encodeEffect(LinkedChat);
const fromLink = Schema.decodeUnknownEffect(LinkedChat);
const toReceived = Schema.encodeEffect(Received);
const fromReceived = Schema.decodeUnknownEffect(Received);

const fromTurns = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ turnId: TurnId, threadId: ThreadId, postId: PostId })),
);

const fromPending = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ id: ApprovalId })));

const fromDecided = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ approvalId: ApprovalId, postId: PostId })),
);

/** What the channel was told of `topic`, or of the one in the same row of a query. */
const toldOf = (channelId: ChannelId, topic: Topic | typeof turn.id | typeof approval.id) =>
  and(eq(channelTold.channelId, channelId), eq(channelTold.topic, topic));

const isUntold = or(isNull(channelTold.status), eq(channelTold.status, "telling"));

/** No chat was linked: the write rolls back. */
class NotLinked extends Data.TaggedError("NotLinked") {}

export const layer = Layer.effect(
  ChannelStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const get = Effect.fn("ChannelStore.get")(function* (channelId: ChannelId) {
      const rows = yield* database
        .select()
        .from(channelLink)
        .where(eq(channelLink.channelId, channelId));

      return Array.head(yield* Effect.forEach(rows, (row) => fromLink(withoutNulls(row))));
    }, Effect.orDie);

    // What came from the chat and what it was told go with its row.
    const unlink = (channelId: ChannelId) =>
      database
        .delete(channelLink)
        .where(eq(channelLink.channelId, channelId))
        .returning({ channelId: channelLink.channelId })
        .pipe(Effect.orDie);

    const add = Effect.fn("ChannelStore.add")(function* (link: LinkedChatType, by: Attribution) {
      const row = yield* toLink(link).pipe(Effect.orDie);

      yield* write(
        channelLinked(link, by),
        Effect.andThen(
          unlink(link.channelId),
          database.insert(channelLink).values(row).pipe(Effect.orDie),
        ),
      );
    });

    const remove = Effect.fn("ChannelStore.remove")(
      (channelId: ChannelId, at: DateTime.Utc, by: Attribution) =>
        write(
          channelUnlinked(channelId, at, by),
          Effect.gen(function* () {
            if (!Array.isReadonlyArrayNonEmpty(yield* unlink(channelId))) {
              return yield* new NotLinked();
            }
          }),
        ).pipe(Effect.catchTag("NotLinked", () => Effect.void)),
    );

    const enter = Effect.fn("ChannelStore.enter")(
      (channelId: ChannelId, threadId: ThreadId) =>
        database
          .update(channelLink)
          .set({ threadId })
          .where(eq(channelLink.channelId, channelId))
          .pipe(Effect.asVoid),
      Effect.orDie,
    );

    const leave = Effect.fn("ChannelStore.leave")(
      (channelId: ChannelId, agentId?: AgentId) =>
        database
          .update(channelLink)
          // None given leaves the one there is.
          .set({ threadId: null, agentId })
          .where(eq(channelLink.channelId, channelId))
          .pipe(Effect.asVoid),
      Effect.orDie,
    );

    const receive = Effect.fn("ChannelStore.receive")(function* (received: ReceivedType) {
      const row = yield* toReceived(received);

      yield* database.insert(channelMessage).values(row).onConflictDoNothing();

      const rows = yield* database
        .select()
        .from(channelMessage)
        .where(and(eq(channelMessage.channelId, row.channelId), eq(channelMessage.key, row.key)));

      return yield* fromReceived(withoutNulls(yield* Effect.fromOption(Array.head(rows))));
    }, Effect.orDie);

    const owed = Effect.fn("ChannelStore.owed")(function* (channelId: ChannelId) {
      const turns = yield* database
        .select({ turnId: turn.id, threadId: turn.threadId, postId: channelMessage.postId })
        .from(channelMessage)
        .innerJoin(message, eq(message.id, channelMessage.messageId))
        .innerJoin(turn, eq(turn.id, message.turnId))
        .leftJoin(channelTold, toldOf(channelId, turn.id))
        .where(
          and(
            eq(channelMessage.channelId, channelId),
            notInArray(turn.status, [...unfinishedStatuses]),
            isUntold,
          ),
        )
        .orderBy(asc(turn.id), asc(message.id));

      const pending = yield* database
        .select({ id: approval.id })
        .from(approval)
        .leftJoin(channelTold, toldOf(channelId, approval.id))
        .where(and(eq(approval.status, "pending"), isUntold))
        .orderBy(asc(approval.createdAt), asc(approval.id));

      const decided = yield* database
        .select({ approvalId: approval.id, postId: channelTold.postId })
        .from(approval)
        .innerJoin(channelTold, toldOf(channelId, approval.id))
        .where(and(ne(approval.status, "pending"), eq(channelTold.status, "shown")))
        .orderBy(asc(approval.decidedAt), asc(approval.id));

      return {
        // A turn that took several messages comes once, with the last.
        turns: Array.fromIterable(
          new Map(Array.map(yield* fromTurns(turns), (one) => [one.turnId, one])).values(),
        ),
        pending: Array.map(yield* fromPending(pending), ({ id }) => id),
        decided: yield* fromDecided(decided),
      };
    }, Effect.orDie);

    const telling = Effect.fn("ChannelStore.telling")(function* (
      channelId: ChannelId,
      topic: Topic,
    ) {
      const noted = yield* database
        .insert(channelTold)
        .values({ channelId, topic, status: "telling" })
        .onConflictDoNothing()
        .returning({ topic: channelTold.topic });

      return !Array.isReadonlyArrayNonEmpty(noted);
    }, Effect.orDie);

    const untold = Effect.fn("ChannelStore.untold")(
      (channelId: ChannelId, topic: Topic) =>
        database.delete(channelTold).where(toldOf(channelId, topic)).pipe(Effect.asVoid),
      Effect.orDie,
    );

    const shown = Effect.fn("ChannelStore.shown")(
      (channelId: ChannelId, approvalId: ApprovalId, postId: PostId) =>
        database
          .update(channelTold)
          .set({ status: "shown", postId })
          .where(toldOf(channelId, approvalId))
          .pipe(Effect.asVoid),
      Effect.orDie,
    );

    const settled = Effect.fn("ChannelStore.settled")(
      (channelId: ChannelId, topic: Topic) =>
        database
          .update(channelTold)
          .set({ status: "settled" })
          .where(toldOf(channelId, topic))
          .pipe(Effect.asVoid),
      Effect.orDie,
    );

    return ChannelStore.Service.of({
      get,
      add,
      remove,
      enter,
      leave,
      receive,
      owed,
      telling,
      untold,
      shown,
      settled,
    });
  }),
);

export * as SqliteChannelStore from "./channel-store.ts";
