import { TelegramChat } from "@effect/chat-telegram";
import { ChannelBot } from "@goodbots/core/channel-bot";
import { Channels } from "@goodbots/core/channels";
import { BotState, ChannelId, TokenRefused } from "@goodbots/domain/channel";
import type { Redacted as RedactedType } from "effect";
import {
  Cause,
  Config,
  ConfigProvider,
  Effect,
  Equal,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Redacted,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import { Chat } from "effect/chat";
import { Connection } from "./connection.ts";
import { TelegramFetch } from "./telegram-fetch.ts";
import { Token } from "./token.ts";

export const channelId = ChannelId.make("telegram");

export interface Options {
  /** The folder of your secrets, where the token is saved. */
  readonly secrets: string;
  /** Where the Bot API is, when it isn't Telegram's own. */
  readonly url: Option.Option<string>;
}

/** How often goodbots looks whether you saved another token by hand. */
const lookAgain = "5 seconds";

/** How long goodbots waits after a bug before it connects again. */
const afterBug = "10 seconds";

type MaybeToken = Option.Option<RedactedType.Redacted>;

const isSame = (one: MaybeToken, other: MaybeToken) =>
  Equal.equals(Option.map(one, Redacted.value), Option.map(other, Redacted.value));

const make = Effect.fnUntraced(function* ({ secrets, url }: Options) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const channels = yield* Channels.Service;
  const config = yield* ConfigProvider.ConfigProvider;
  const state = yield* SubscriptionRef.make<BotState>(BotState.cases.Connecting.make({}));

  /** Has an offer once you connected or disconnected. */
  const saved = yield* Queue.sliding<void>(1);

  const file = path.join(secrets, Token.secretName);

  // Asked each time: one you save while goodbots runs is there.
  const token = Config.option(Config.Redacted(Token.secretName)).pipe(
    Effect.map(Option.flatMap(Token.findIn)),
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning(`goodbots can't read ${Token.secretName}`, error),
        Option.none<RedactedType.Redacted>(),
      ),
    ),
    Effect.provideService(ConfigProvider.ConfigProvider, config),
  );

  const telegram = (token: RedactedType.Redacted) =>
    TelegramChat.layer({
      token,
      apiUrl: Option.getOrUndefined(url),
      unverified: { buttons: true },
    }).pipe(Layer.provideMerge(Chat.layer), Layer.provide(TelegramFetch.layer));

  const stands = (next: BotState) => SubscriptionRef.set(state, next);

  const connected = (token: RedactedType.Redacted) =>
    stands(BotState.cases.Connecting.make({})).pipe(
      Effect.andThen(Connection.serve(channelId, stands)),
      Effect.scoped,
      Effect.provide(telegram(token)),
      Effect.provideService(Channels.Service, channels),
      Effect.catchCause((cause) =>
        Cause.hasInterrupts(cause)
          ? Effect.failCause(cause)
          : Effect.andThen(
              Effect.logError("The Telegram bot broke goodbots", cause),
              Effect.sleep(afterBug),
            ),
      ),
    );

  /** Ends once the token isn't `now` any more. */
  const another = (now: MaybeToken): Effect.Effect<void> =>
    Effect.sleep(lookAgain).pipe(
      Effect.andThen(token),
      Effect.flatMap((next) => (isSame(next, now) ? another(now) : Effect.void)),
    );

  yield* Effect.gen(function* () {
    const now = yield* token;

    const run = Option.match(now, {
      onNone: () => Effect.andThen(stands(BotState.cases.Off.make({})), Effect.never),
      onSome: connected,
    });

    // The same token connected again is tried at once too.
    yield* Effect.raceAllFirst([run, another(now), Queue.take(saved)]);
  }).pipe(Effect.forever, Effect.forkScoped);

  const oneAtATime = Semaphore.withPermit(yield* Semaphore.make(1));

  const forget = Effect.orDie(fileSystem.remove(file, { force: true }));

  /** Written whole to a file beside it, then renamed over it, so a crash never leaves half a token. */
  const save = Effect.fnUntraced(function* (token: RedactedType.Redacted) {
    const next = `${file}.next`;

    yield* fileSystem.makeDirectory(secrets, { recursive: true, mode: 0o700 });
    yield* fileSystem.remove(next, { force: true });
    yield* fileSystem.writeFileString(next, Redacted.value(token), { mode: 0o600 });
    yield* fileSystem.rename(next, file);
  }, Effect.orDie);

  const connect = Effect.fn("TelegramBot.connect")(function* (text: RedactedType.Redacted) {
    const found = Token.findIn(text);

    if (Option.isNone(found)) {
      return yield* new TokenRefused({ why: "none" });
    }

    const bot = yield* Connection.whoIs.pipe(
      Effect.provide(telegram(found.value)),
      Effect.mapError(
        (error) =>
          new TokenRefused({
            why: Connection.troubleOf(error) === "refused" ? "refused" : "unreachable",
          }),
      ),
    );

    yield* save(found.value);

    // What the environment gives wins, also when it holds no token.
    if (!isSame(yield* token, found)) {
      yield* forget;

      return yield* new TokenRefused({ why: "environment" });
    }

    yield* Queue.offer(saved, undefined);

    return bot;
  }, oneAtATime);

  const disconnect = Effect.gen(function* () {
    yield* forget;
    yield* Queue.offer(saved, undefined);

    return Option.isNone(yield* token);
  }).pipe(oneAtATime, Effect.withSpan("TelegramBot.disconnect"));

  return ChannelBot.Service.of({
    follow: Stream.changes(SubscriptionRef.changes(state)),
    state: SubscriptionRef.get(state),
    linkTo: ({ username }, code) => `https://t.me/${username}?start=${code}`,
    connect,
    disconnect,
  });
});

/** The bot, with the folder of your secrets read from config, and where the Bot API is, for one you run yourself. */
export const layerConfig = (options: { readonly secrets: Config.Config<string> }) =>
  Layer.effect(
    ChannelBot.Service,
    Effect.gen(function* () {
      const path = yield* Path.Path;

      return yield* make({
        secrets: path.resolve(yield* options.secrets),
        url: yield* Config.option(Config.String("GOODBOTS_TELEGRAM_URL")),
      });
    }),
  );

export * as TelegramBot from "./bot.ts";
