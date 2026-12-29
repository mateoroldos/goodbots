import { TelegramBotApi } from "@effect/chat-telegram/TelegramBotApi";
import { TelegramChat } from "@effect/chat-telegram";
import { Channels } from "@goodbots/core/channels";
import type { Messenger } from "@goodbots/core/messenger";
import { maxFileBytes } from "@goodbots/domain/file";
import type { ApprovalId, Decision } from "@goodbots/domain/approval";
import type { Bot, ChannelId } from "@goodbots/domain/channel";
import { PostId } from "@goodbots/domain/channel";
import { Array, Effect, Layer, Option, Predicate, Schedule, Schema, Stream } from "effect";
import { ChatHandler, ChatInteraction } from "effect/chat";
import { TelegramMessenger } from "./telegram-messenger.ts";

/** Formatting of a part of a message, counted as JavaScript counts characters. */
const Entity = Schema.Struct({
  type: Schema.String,
  offset: Schema.Int,
  length: Schema.Int,
  /** Where the part leads, for one that is a link. */
  url: Schema.optionalKey(Schema.String),
});

const file = {
  file_id: Schema.String,
  /** In bytes, when Telegram knows. */
  file_size: Schema.optionalKey(Schema.Finite),
};

const Message = Schema.Struct({
  message_id: Schema.Int,
  chat: Schema.Struct({ id: Schema.Int, type: Schema.String }),
  from: Schema.Struct({
    id: Schema.Int,
    first_name: Schema.String,
    last_name: Schema.optionalKey(Schema.String),
  }),
  text: Schema.optionalKey(Schema.String),
  entities: Schema.optionalKey(Schema.Array(Entity)),
  /** The words under a file. */
  caption: Schema.optionalKey(Schema.String),
  caption_entities: Schema.optionalKey(Schema.Array(Entity)),
  /** One photo in several sizes, the largest last. */
  photo: Schema.optionalKey(Schema.Array(Schema.Struct(file))),
  document: Schema.optionalKey(
    Schema.Struct({ ...file, file_name: Schema.optionalKey(Schema.String) }),
  ),
  /** Recorded in the chat. */
  voice: Schema.optionalKey(Schema.Struct(file)),
  /** Any other sound. */
  audio: Schema.optionalKey(
    Schema.Struct({ ...file, file_name: Schema.optionalKey(Schema.String) }),
  ),
  forward_origin: Schema.optionalKey(Schema.Json),
  via_bot: Schema.optionalKey(Schema.Json),
});

const messageIn = Schema.decodeUnknownOption(Schema.Struct({ message: Message }));

/** What goodbots takes nothing of. A message with none of these, no file and no text says that something happened in the chat. */
const others = [
  "animation",
  "checklist",
  "contact",
  "dice",
  "game",
  "location",
  "paid_media",
  "poll",
  "rich_message",
  "sticker",
  "story",
  "video",
  "video_note",
];

const holdsOther = (update: Schema.Json) =>
  Predicate.hasProperty(update, "message") &&
  Array.some(others, (name) => Predicate.hasProperty(update.message, name));

const Album = Schema.Struct({ message: Schema.Struct({ media_group_id: Schema.String }) });

/** The album a message is part of: Telegram sends each of its files as a message of its own. */
export const albumOf = (update: Schema.Json | undefined) =>
  Option.map(Schema.decodeUnknownOption(Album)(update), ({ message }) => message.media_group_id);

/** Updates in the order they came, those of one album together. */
export const together = <A extends Schema.Json>(updates: ReadonlyArray<A>) =>
  Array.isReadonlyArrayNonEmpty(updates)
    ? Array.groupWith(
        updates,
        (one, next) =>
          Option.isSome(albumOf(one)) &&
          Option.getOrUndefined(albumOf(one)) === Option.getOrUndefined(albumOf(next)),
      )
    : [];

/**
 * The text with the address of each link after its words: Telegram keeps those apart, and shows only the words. From
 * the last link, so the places of those before it stay.
 */
const withAddresses = ({
  caption = "",
  text = caption,
  caption_entities: under = [],
  entities = under,
}: typeof Message.Type) =>
  Array.reduceRight(entities, text, (said, { offset, length, url }) => {
    const end = offset + length;

    return url === undefined || said.slice(offset, end) === url
      ? said
      : `${said.slice(0, end)} (${url})${said.slice(end)}`;
  });

const Found = Schema.Struct({ file_path: Schema.String });

/** Takes what Telegram sends to core, and answers. It never fails: whatever breaks is logged. */
export const receiver = Effect.fnUntraced(function* (
  channelId: ChannelId,
  { username }: Bot,
  messenger: Messenger.Interface,
) {
  const channels = yield* Channels.Service;
  const { botId, call, file } = yield* TelegramBotApi;

  /** Tried again for two minutes, as what lost a file often loses this too. */
  const say = (chatId: string, markdown: string) =>
    messenger.post(chatId, { markdown }).pipe(
      Effect.retry({
        while: ({ why }) => why === "later",
        schedule: Schedule.exponential("2 seconds"),
        times: 6,
      }),
      Effect.catch(({ why }) => Effect.logWarning(`Telegram didn't take an answer: ${why}`)),
    );

  const download = Effect.fnUntraced(
    function* (file_id: string) {
      const { file_path } = yield* Effect.flatMap(
        call("getFile", { file_id }),
        Schema.decodeUnknownEffect(Found),
      );

      const chunks = yield* Stream.runCollect(file(file_path, { maxBytes: maxFileBytes }));

      return new Uint8Array(Buffer.concat(chunks));
    },
    Effect.mapError((error) =>
      Predicate.isTagged(error, "ChatError") && Predicate.isTagged(error.reason, "TooLarge")
        ? ("big" as const)
        : ("lost" as const),
    ),
  );

  /** The files of a message, by the names they came with. Telegram gives a photo none. */
  const filesOf = (update: Schema.Json): ReadonlyArray<Channels.Attached> => {
    const found = messageIn(update);

    // An animation comes as a plain file too, for programs that don't know it.
    if (Option.isNone(found) || holdsOther(update)) {
      return [];
    }

    const { photo = [], document, voice, audio } = found.value.message;

    const files = [
      ...Array.map(Option.toArray(Array.last(photo)), (one) => ({ ...one, name: "photo.jpg" })),
      ...(document === undefined ? [] : [{ ...document, name: document.file_name ?? "File" }]),
      ...(audio === undefined ? [] : [{ ...audio, name: audio.file_name ?? "Recording" }]),
      ...(voice === undefined ? [] : [{ ...voice, name: "Voice note" }]),
    ];

    return Array.map(files, ({ name, file_id, file_size = 0 }) => ({
      name,
      isVoiceNote: file_id === voice?.file_id,
      bytes: file_size > maxFileBytes ? Effect.fail("big" as const) : download(file_id),
    }));
  };

  /** Has core hear the message in `update`, if there is one, with the files of the `rest` of its album. */
  const hear = Effect.fnUntraced(function* (update: Schema.Json, rest: ReadonlyArray<Schema.Json>) {
    const key = TelegramChat.deliveryKey(update, { botId });
    const found = messageIn(update);

    if (Option.isNone(key) || Option.isNone(found)) {
      return;
    }

    const { message } = found.value;

    const whole = [update, ...rest];

    const texts = Array.map(
      Array.getSomes(Array.map(whole, (one) => messageIn(one))),
      ({ message }) => withAddresses(message),
    );

    const { chat, from } = message;
    const chatId = String(chat.id);

    const answer = yield* channels.hear({
      channelId,
      key: key.value,
      postId: PostId.make(String(message.message_id)),
      bot: username,
      chatId,
      isPrivate: chat.type === "private",
      userId: String(from.id),
      name: `${from.first_name} ${from.last_name ?? ""}`,
      text: Array.join(
        Array.filter(texts, (words) => words !== ""),
        "\n\n",
      ),
      files: Array.flatMap(whole, filesOf),
      hasOther: Array.some(whole, holdsOther),
      isForwarded: message.forward_origin !== undefined || message.via_bot !== undefined,
    });

    if (Option.isSome(answer)) {
      yield* say(chatId, answer.value);
    }
  });

  const press = (decision: Decision) => (click: ChatInteraction.Click<ApprovalId>) =>
    channels
      .press({
        channelId,
        userId: click.userId,
        postId: PostId.make(click.messageId),
        approvalId: click.value,
        decision,
      })
      .pipe(
        Effect.catchCause((cause) => Effect.logError("A press in Telegram broke goodbots", cause)),
        Effect.as(ChatInteraction.ack),
      );

  const Presses = ChatInteraction.group(TelegramMessenger.approve, TelegramMessenger.decline)
    .toLayer({ a: press("approved"), d: press("denied") })
    .pipe(Layer.provideMerge(ChatInteraction.layer()));

  // Messages are heard above, so the library is left the presses: it checks each against the buttons of its message.
  const context = yield* Layer.build(
    Layer.merge(
      ChatHandler.layer(() => Effect.void),
      Presses,
    ),
  );

  const { receive } = yield* TelegramChat.TelegramChat;

  return ([update, ...rest]: Array.NonEmptyReadonlyArray<Schema.Json>) =>
    (Predicate.hasProperty(update, "callback_query")
      ? Effect.asVoid(Effect.provideContext(receive(update), context))
      : hear(update, rest)
    ).pipe(
      Effect.catchCause((cause) => Effect.logError("A Telegram update broke goodbots", cause)),
    );
});

export * as Updates from "./updates.ts";
