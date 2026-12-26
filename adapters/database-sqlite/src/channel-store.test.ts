import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { ApprovalStore } from "@goodbots/core/approval-store";
import { ChannelStore } from "@goodbots/core/channel-store";
import { ThreadStore } from "@goodbots/core/thread-store";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Approval, ApprovalId, Requester } from "@goodbots/domain/approval";
import { ChannelId, LinkedChat, PostId, Received } from "@goodbots/domain/channel";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { Thread, ThreadId } from "@goodbots/domain/thread";
import { Event, Trigger, Turn, TurnId } from "@goodbots/domain/turn";
import { Array, Effect, Option } from "effect";
import { SqliteDatabase } from "./database.ts";
import { noon, randal, uuid } from "./test-fixtures.ts";

const telegram = ChannelId.make("telegram");

const byYou = (n: number) => ({
  activityId: ActivityId.fromUuid(uuid(n)),
  actor: Actor.cases.You.make({}),
});

const link = LinkedChat.make({
  channelId: telegram,
  userId: "7",
  chatId: "7",
  bot: "my_bot",
  name: "Mateo",
  createdAt: noon,
});

const thread = Thread.make({
  id: ThreadId.fromUuid(uuid(1)),
  agentId: randal.id,
  title: "Flights",
  named: "message",
  createdAt: noon,
});

const received = (n: number, key = `update-${n}`) =>
  Received.make({
    channelId: telegram,
    key,
    postId: PostId.make(`${n}`),
    messageId: MessageId.fromUuid(uuid(n)),
    agentId: randal.id,
  });

const turn = Turn.make({
  id: TurnId.fromUuid(uuid(1)),
  threadId: thread.id,
  trigger: Trigger.cases.You.make({}),
  status: "queued",
  createdAt: noon,
  updatedAt: noon,
});

const message = (n: number) =>
  Message.make({
    id: MessageId.fromUuid(uuid(n)),
    threadId: thread.id,
    turnId: turn.id,
    author: Author.cases.You.make({}),
    parts: [{ type: "text", text: "Any news?" }],
    createdAt: noon,
  });

const approval = Approval.make({
  id: ApprovalId.fromUuid(uuid(1)),
  requester: Requester.cases.Outside.make({ client: "claude-code" }),
  call: { name: "Bash", params: { command: "git push" } },
  status: "pending",
  createdAt: noon,
});

const database = SqliteDatabase.layer({ filename: ":memory:" });

it.effect("answers a message that comes again with the one it stored first", () =>
  Effect.gen(function* () {
    const channels = yield* ChannelStore.Service;

    yield* channels.add(link, byYou(1));

    const first = yield* channels.receive(received(1, "update"));
    const again = yield* channels.receive(received(2, "update"));

    assert.deepStrictEqual([first, again], [received(1, "update"), received(1, "update")]);
  }).pipe(Effect.provide(database)),
);

it.effect("owes a turn once it ends, with the last message it took, until it is settled", () =>
  Effect.gen(function* () {
    const channels = yield* ChannelStore.Service;
    const threads = yield* ThreadStore.Service;

    yield* channels.add(link, byYou(1));
    yield* threads.add(thread, byYou(2));
    yield* channels.receive(received(1));
    yield* channels.receive(received(2));
    yield* threads.queue(turn, message(1));
    yield* threads.advance(turn.id, Event.cases.Start.make({}));
    yield* threads.join(message(2));

    const whileRunning = yield* channels.owed(telegram);

    yield* threads.advance(turn.id, Event.cases.Finish.make({}));

    const ended = yield* channels.owed(telegram);
    const wasNoted = yield* channels.telling(telegram, turn.id);
    const unsure = yield* channels.owed(telegram);
    const isNoted = yield* channels.telling(telegram, turn.id);

    yield* channels.settled(telegram, turn.id);

    const settled = yield* channels.owed(telegram);
    const owed = [{ turnId: turn.id, threadId: thread.id, postId: PostId.make("2") }];

    assert.deepStrictEqual(
      Array.map([whileRunning, ended, unsure, settled], ({ turns }) => turns),
      [[], owed, owed, []],
    );
    assert.deepStrictEqual([wasNoted, isNoted], [false, true]);
  }).pipe(Effect.provide(database)),
);

it.effect("owes an approval, then its decision, wherever it was made", () =>
  Effect.gen(function* () {
    const channels = yield* ChannelStore.Service;
    const approvals = yield* ApprovalStore.Service;
    const post = PostId.make("5");

    yield* channels.add(link, byYou(1));
    yield* approvals.request(approval, ActivityId.fromUuid(uuid(2)));

    const asked = yield* channels.owed(telegram);

    yield* channels.telling(telegram, approval.id);
    yield* channels.shown(telegram, approval.id, post);

    const shown = yield* channels.owed(telegram);

    yield* approvals.decide(approval.id, "approved", byYou(3));

    const decided = yield* channels.owed(telegram);

    assert.deepStrictEqual(asked.pending, [approval.id]);
    assert.deepStrictEqual([shown.pending, shown.decided], [[], []]);
    assert.deepStrictEqual(decided.decided, [{ approvalId: approval.id, postId: post }]);
  }).pipe(Effect.provide(database)),
);

it.effect("tells a chat linked later nothing of the one before it", () =>
  Effect.gen(function* () {
    const channels = yield* ChannelStore.Service;
    const threads = yield* ThreadStore.Service;
    const log = yield* ActivityLog.Service;

    yield* channels.add(link, byYou(1));
    yield* threads.add(thread, byYou(2));
    yield* channels.receive(received(1));
    yield* threads.queue(turn, message(1));
    yield* threads.advance(turn.id, Event.cases.Cancel.make({}));
    yield* channels.remove(telegram, noon, byYou(3));
    yield* channels.remove(telegram, noon, byYou(4));

    const unlinked = yield* channels.get(telegram);
    const theirs = LinkedChat.make({ ...link, userId: "8", chatId: "8", name: "Sofi" });

    yield* channels.add(theirs, byYou(5));

    assert.deepStrictEqual(unlinked, Option.none());
    assert.deepStrictEqual(yield* channels.get(telegram), Option.some(theirs));
    assert.deepStrictEqual((yield* channels.owed(telegram)).turns, []);
    assert.deepStrictEqual(
      Array.map(yield* log.latest(10), ({ action }) => action._tag),
      ["ChannelLinked", "ChannelUnlinked", "ThreadStarted", "ChannelLinked"],
    );
  }).pipe(Effect.provide(database)),
);
