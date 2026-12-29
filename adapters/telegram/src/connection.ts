import { TelegramBotApi } from "@effect/chat-telegram/TelegramBotApi";
import { Channels } from "@goodbots/core/channels";
import type { BotTrouble, ChannelId } from "@goodbots/domain/channel";
import { Bot, BotState } from "@goodbots/domain/channel";
import { Array, Clock, Duration, Effect, Option, Predicate, Queue, Result, Schema } from "effect";
import type { ChatError } from "effect/chat/ChatError";
import { TelegramMessenger } from "./telegram-messenger.ts";
import { Updates } from "./updates.ts";

/** How long goodbots waits after Telegram fails it, longer each time, up to `last`. */
const pause = { first: Duration.seconds(2), last: Duration.minutes(1) };

/** How long a read waits at Telegram for a message to come. */
const readLasts = Duration.seconds(30);

/** How many times in a row Telegram may not answer before goodbots says so: a laptop that wakes up fails once or twice. */
const blips = 2;

/** How long goodbots must read the bot's messages undisturbed before it says it has the bot to itself. */
const alone = Duration.minutes(1);

/** How often goodbots looks for what came next, while it still works on a message. */
const looksAgain = Duration.seconds(1);

/** How long goodbots waits for the rest of an album. */
const albumGathers = Duration.seconds(1);

/** What Telegram offers when you type `/` in the chat. */
const commands = [
  { command: "new", description: "Start another thread" },
  { command: "stop", description: "Stop what the agent is doing" },
  { command: "help", description: "What you can do here" },
];

const Me = Schema.Struct({ username: Schema.NonEmptyString, first_name: Schema.NonEmptyString });

const Update = Schema.StructWithRest(Schema.Struct({ update_id: Schema.Int }), [
  Schema.Record(Schema.String, Schema.Json),
]);

type Update = typeof Update.Type;

const Answered = Schema.Array(Update);

/** What Telegram didn't do: it refused, or answered what goodbots can't read. */
type Failure = ChatError | Schema.SchemaError;

export const troubleOf = (error: Failure): BotTrouble => {
  if (!Predicate.isTagged(error, "ChatError")) {
    return "unreachable";
  }

  const { reason } = error;

  if (Predicate.isTagged(reason, "Unauthenticated")) {
    return "refused";
  }

  return Predicate.isTagged(reason, "InvalidRequest") && reason.detail === "conflict"
    ? "taken"
    : "unreachable";
};

/** How long to wait after so many failures in a row. */
const waitAfter = (failures: number) =>
  Duration.min(Duration.times(pause.first, 2 ** Math.min(failures - 1, 10)), pause.last);

/** Who the bot is, as Telegram has it. */
export const whoIs = Effect.gen(function* () {
  const api = yield* TelegramBotApi;

  const me = yield* Effect.flatMap(
    api.call("getMe", {}, { retry: false }),
    Schema.decodeUnknownEffect(Me),
  );

  return Bot.make({ username: me.username, name: me.first_name });
});

/** Keeps the bot connected, and says how it stands through `stands`. */
export const serve = Effect.fnUntraced(function* (
  channelId: ChannelId,
  stands: (state: BotState) => Effect.Effect<void>,
) {
  const api = yield* TelegramBotApi;
  const channels = yield* Channels.Service;

  let failures = 0;

  /** Who the bot is, once Telegram says. */
  const known: Effect.Effect<Bot, never, TelegramBotApi> = Effect.catch(
    whoIs,
    Effect.fnUntraced(function* (error) {
      failures += 1;

      yield* stands(BotState.cases.Failing.make({ why: troubleOf(error) }));
      yield* Effect.sleep(waitAfter(failures));

      return yield* known;
    }),
  );

  const bot = yield* known;

  failures = 0;

  let trouble = Option.none<BotTrouble>();
  let isBlocked = false;

  const show = Effect.suspend(() => {
    const why = Option.orElse(trouble, () =>
      isBlocked ? Option.some<BotTrouble>("blocked") : Option.none(),
    );

    return stands(
      Option.match(why, {
        onNone: () => BotState.cases.Connected.make({ bot }),
        onSome: (why) => BotState.cases.Failing.make({ why, bot }),
      }),
    );
  });

  yield* show;

  const messenger = yield* TelegramMessenger.make((blocked) => {
    isBlocked = blocked;

    return show;
  });

  const receive = yield* Updates.receiver(channelId, bot, messenger);

  yield* Effect.forkScoped(channels.tell(channelId, bot.username, messenger));

  // A bot without them works all the same.
  yield* Effect.forkScoped(Effect.ignore(api.call("setMyCommands", { commands }, { write: true })));

  /** The first update Telegram is asked for: it forgets those before. */
  let offset: number | undefined;

  /** The updates goodbots began with since, in the order they came, and whether it is done with each. */
  const begun = new Map<number, boolean>();

  /** Holds something once goodbots is done with one. */
  const done = yield* Queue.sliding<void>(1);

  let takenAt = Number.NEGATIVE_INFINITY;

  const read = Effect.suspend(() =>
    api.call(
      "getUpdates",
      {
        offset,
        timeout: Duration.toSeconds(readLasts),
        allowed_updates: ["message", "callback_query"],
      },
      { retry: false },
    ),
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Answered)),
    Effect.map(Array.filter(({ update_id }) => !begun.has(update_id))),
  );

  /** Has goodbots work on `one` beside the reading, so a slow message holds up no press and no `/stop`. */
  const begin = (one: Array.NonEmptyReadonlyArray<Update>) => {
    const mark = (isDone: boolean) => {
      for (const { update_id } of one) {
        begun.set(update_id, isDone);
      }
    };

    mark(false);

    return receive(one).pipe(
      Effect.andThen(
        Effect.suspend(() => {
          mark(true);

          return Queue.offer(done, undefined);
        }),
      ),
      // At once, so they begin in the order they came.
      Effect.forkScoped({ startImmediately: true }),
    );
  };

  /** Moves `offset` up to the first update that isn't done: if goodbots stops, Telegram sends it again. */
  const confirm = () => {
    for (const [id, isDone] of begun) {
      if (!isDone) {
        return;
      }

      offset = id + 1;
      begun.delete(id);
    }
  };

  /** What came, with an album it ends in whole. All of it comes again, as goodbots hasn't said it has any. */
  const gathered: (updates: ReadonlyArray<Update>) => Effect.Effect<ReadonlyArray<Update>> =
    Effect.fnUntraced(function* (updates) {
      if (Option.isNone(Updates.albumOf(updates.at(-1)))) {
        return updates;
      }

      yield* Effect.sleep(albumGathers);

      const again = yield* Effect.orElseSucceed(read, () => updates);

      return again.length > updates.length ? yield* gathered(again) : updates;
    });

  const failed = Effect.fnUntraced(function* (why: BotTrouble) {
    failures += 1;

    if (why === "taken") {
      takenAt = yield* Clock.currentTimeMillis;
    }

    if (why !== "unreachable" || failures > blips) {
      trouble = Option.some(why);
    }

    yield* show;
    yield* Effect.sleep(waitAfter(failures));
  });

  return yield* Effect.forever(
    Effect.gen(function* () {
      const updates = yield* Effect.result(read);

      if (Result.isFailure(updates)) {
        return yield* failed(troubleOf(updates.failure));
      }

      const now = yield* Clock.currentTimeMillis;

      // Two programs that read one bot take turns to fail, so one read that works says little.
      if (now - takenAt >= Duration.toMillis(alone)) {
        failures = 0;
        trouble = Option.none();
        yield* show;
      }

      yield* Effect.forEach(Updates.together(yield* gathered(updates.success)), begin);
      confirm();

      // Telegram answers at once while it holds one that isn't done, also when nothing else came.
      if (begun.size > 0) {
        yield* Effect.raceFirst(Queue.take(done), Effect.sleep(looksAgain));
        confirm();
      }
    }),
  );
});

export * as Connection from "./connection.ts";
