import type { AgentId } from "@goodbots/domain/agent";
import type { Attribution } from "@goodbots/domain/activity";
import type { ApprovalId } from "@goodbots/domain/approval";
import type { ChannelId, LinkedChat, PostId, Received } from "@goodbots/domain/channel";
import type { ThreadId } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import type { DateTime, Effect, Option } from "effect";
import { Context } from "effect";

/** What a channel is told of: a turn that ended, or an approval. */
export type Topic = TurnId | ApprovalId;

/** What a channel still has to be told. */
export interface Owed {
  /** Turns that ended and took a message from the channel, oldest first, each with the last of those messages. */
  readonly turns: ReadonlyArray<{
    readonly turnId: TurnId;
    readonly threadId: ThreadId;
    readonly postId: PostId;
  }>;
  /** Approvals that wait on you, oldest first. */
  readonly pending: ReadonlyArray<ApprovalId>;
  /** Approvals that were decided since the channel showed them, and the message that shows each. */
  readonly decided: ReadonlyArray<{ readonly approvalId: ApprovalId; readonly postId: PostId }>;
}

/** Where the chats you linked are kept, with what came from each and what it was told. */
export interface Interface {
  readonly get: (channelId: ChannelId) => Effect.Effect<Option.Option<LinkedChat>>;
  /** Links a chat, in place of the one its channel had and all that was kept of that. */
  readonly add: (link: LinkedChat, by: Attribution) => Effect.Effect<void>;
  /** Unlinks the channel's chat, and forgets what came from it and what it was told. Nothing when it has none. */
  readonly remove: (channelId: ChannelId, at: DateTime.Utc, by: Attribution) => Effect.Effect<void>;
  /** Puts the channel's chat in `threadId`. */
  readonly enter: (channelId: ChannelId, threadId: ThreadId) => Effect.Effect<void>;
  /** Takes the channel's chat out of its thread, so what you write next starts one: with `agentId`, when given, from now on. */
  readonly leave: (channelId: ChannelId, agentId?: AgentId) => Effect.Effect<void>;
  /** Stores a message that came, unless one with its key is stored already: then that one answers. */
  readonly receive: (received: Received) => Effect.Effect<Received>;
  readonly owed: (channelId: ChannelId) => Effect.Effect<Owed>;
  /** Notes that the channel is about to be told of `topic`. Answers whether that was noted before, so it may know. */
  readonly telling: (channelId: ChannelId, topic: Topic) => Effect.Effect<boolean>;
  /** The channel wasn't told of `topic` after all, for certain. */
  readonly untold: (channelId: ChannelId, topic: Topic) => Effect.Effect<void>;
  /** The channel shows the approval in `postId`, which is owed the decision. */
  readonly shown: (
    channelId: ChannelId,
    approvalId: ApprovalId,
    postId: PostId,
  ) => Effect.Effect<void>;
  /** Nothing more of `topic` is owed to the channel. */
  readonly settled: (channelId: ChannelId, topic: Topic) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ChannelStore") {}

export * as ChannelStore from "./channel-store.ts";
