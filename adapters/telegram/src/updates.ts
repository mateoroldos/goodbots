import { TelegramBotApi } from "@effect/chat-telegram/TelegramBotApi";
import { TelegramChat } from "@effect/chat-telegram";
import { Channels } from "@goodbots/core/channels";
import type { Messenger } from "@goodbots/core/messenger";
import type { ApprovalId, Decision } from "@goodbots/domain/approval";
import type { Bot, ChannelId } from "@goodbots/domain/channel";
import { PostId } from "@goodbots/domain/channel";
import { Array, Effect, Layer, Option, Predicate, Schema } from "effect";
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
  forward_origin: Schema.optionalKey(Schema.Json),
  via_bot: Schema.optionalKey(Schema.Json),
});

const messageIn = Schema.decodeUnknownOption(Schema.Struct({ message: Message }));

/** What a message can hold besides text. One with none of these and no text says that something happened in the chat. */
const files = [
  "animation",
  "audio",
  "checklist",
  "contact",
  "dice",
  "document",
  "game",
  "location",
  "paid_media",
  "photo",
  "poll",
  "rich_message",
  "sticker",
  "story",
  "video",
  "video_note",
  "voice",
];

const holdsFile = (update: Schema.Json) =>
  Predicate.hasProperty(update, "message") &&
  Array.some(files, (name) => Predicate.hasProperty(update.message, name));

/**
 * The text with the address of each link after its words: Telegram keeps those apart, and shows only the words. From
 * the last link, so the places of those before it stay.
 */
const withAddresses = ({ text = "", entities = [] }: typeof Message.Type) =>
  Array.reduceRight(entities, text, (said, { offset, length, url }) => {
    const end = offset + length;

    return url === undefined || said.slice(offset, end) === url
      ? said
      : `${said.slice(0, end)} (${url})${said.slice(end)}`;
  });

/** Takes what Telegram sends to core, and answers. It never fails: whatever breaks is logged. */
export const receiver = Effect.fnUntraced(function* (
  channelId: ChannelId,
  { username }: Bot,
  messenger: Messenger.Interface,
) {
  const channels = yield* Channels.Service;
  const { botId } = yield* TelegramBotApi;

  const say = (chatId: string, markdown: string) =>
    Effect.catch(messenger.post(chatId, { markdown }), ({ why }) =>
      Effect.logWarning(`Telegram didn't take an answer: ${why}`),
    );

  /** Has core hear the message in `update`, if there is one. */
  const hear = Effect.fnUntraced(function* (update: Schema.Json) {
    const key = TelegramChat.deliveryKey(update, { botId });
    const found = messageIn(update);

    if (Option.isNone(key) || Option.isNone(found)) {
      return;
    }

    const { message } = found.value;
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
      text: withAddresses(message),
      hasFile: holdsFile(update),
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

  return (update: Schema.Json) =>
    (Predicate.hasProperty(update, "callback_query")
      ? Effect.asVoid(Effect.provideContext(receive(update), context))
      : hear(update)
    ).pipe(
      Effect.catchCause((cause) => Effect.logError("A Telegram update broke goodbots", cause)),
    );
});

export * as Updates from "./updates.ts";
