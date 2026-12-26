import { Schema } from "effect";
import { AgentId } from "./agent.ts";
import { MessageId } from "./message.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";

/** The name of the service a channel is on: `telegram`. */
export const ChannelId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z]+$/)),
  Schema.brand("ChannelId"),
);

export type ChannelId = typeof ChannelId.Type;

/** A message in a channel, as its service names it: what an answer quotes, and what a decision is written in. */
export const PostId = Schema.NonEmptyString.pipe(Schema.brand("PostId"));

export type PostId = typeof PostId.Type;

/** The chat you linked: the only one goodbots hears and writes to in its channel. */
export const LinkedChat = Schema.Struct({
  channelId: ChannelId,
  /** Who you are there, by the id its service gives you: a name can become someone else's. */
  userId: Schema.NonEmptyString,
  /** Where goodbots writes to you. */
  chatId: Schema.NonEmptyString,
  /** The username of the bot the chat is with. Another bot's messages have ids of their own. */
  bot: Schema.NonEmptyString,
  /** What you are called there. */
  name: Text,
  /** Who your new threads go to, once you chose. */
  agentId: Schema.optionalKey(AgentId),
  /** The thread the chat is in. None at first, and after you ask for a new one. */
  threadId: Schema.optionalKey(ThreadId),
  createdAt: Schema.DateTimeUtcFromString,
});

export type LinkedChat = typeof LinkedChat.Type;

/** A message you wrote in a channel, with the thread it is for, as they were when it came. */
export const Received = Schema.Struct({
  channelId: ChannelId,
  /** The service's id for this delivery, the same when it sends the message again. */
  key: Schema.NonEmptyString,
  postId: PostId,
  /** What the message is called in its thread. */
  messageId: MessageId,
  /** The agent it starts a thread with, when `threadId` is none. */
  agentId: AgentId,
  threadId: Schema.optionalKey(ThreadId),
});

export type Received = typeof Received.Type;

/** What goodbots speaks through in a channel, as its service calls it. */
export const Bot = Schema.Struct({
  /** Names it alone in the whole service, without the `@`. */
  username: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
});

export type Bot = typeof Bot.Type;

/**
 * Why a bot doesn't work.
 * - `refused`: the service takes its token no more, or never did.
 * - `taken`: another program reads its messages, which can go to one alone.
 * - `unreachable`: the service doesn't answer.
 * - `blocked`: you stopped the bot there, or never started it.
 */
export const BotTrouble = Schema.Literals(["refused", "taken", "unreachable", "blocked"]);

export type BotTrouble = typeof BotTrouble.Type;

/** How a channel's bot stands. goodbots tries a failing one again by itself. */
export const BotState = Schema.TaggedUnion({
  /** goodbots has no token for it. */
  Off: {},
  Connecting: {},
  Connected: { bot: Bot },
  Failing: { why: BotTrouble, bot: Schema.optionalKey(Bot) },
});

export type BotState = typeof BotState.Type;

/**
 * A token goodbots can't use, so it keeps the one it had: there is `none` in what you gave, the service `refused` it,
 * it was `unreachable`, so goodbots couldn't tell, or the `environment` gives one, which wins over any you save.
 */
export class TokenRefused extends Schema.TaggedError<
  TokenRefused,
  { readonly brand: unique symbol }
>()(
  "TokenRefused",
  { why: Schema.Literals(["none", "refused", "unreachable", "environment"]) },
  { httpApiStatus: 422 },
) {}
