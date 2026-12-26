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
