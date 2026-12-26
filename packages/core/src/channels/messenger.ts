import type { ApprovalId } from "@goodbots/domain/approval";
import type { PostId } from "@goodbots/domain/channel";
import type { Effect } from "effect";
import { Data } from "effect";

/** What goodbots writes in a chat. */
export interface Post {
  readonly markdown: string;
  /** The message it quotes. */
  readonly replyTo?: PostId;
  /** The two buttons that decide an approval, by what they say. */
  readonly decides?: {
    readonly approvalId: ApprovalId;
    readonly approve: string;
    readonly decline: string;
  };
}

/** Why something isn't in the chat. */
export class NotPosted extends Data.TaggedError("NotPosted")<{
  /**
   * - `later`: nothing happened, and it may work another time: the service is down, or refuses goodbots for now.
   * - `unsure`: it may be there.
   * - `refused`: nothing happened, and the service will never take this one.
   * - `cut`: its start is there, and the service will never take the rest.
   */
  readonly why: "later" | "unsure" | "refused" | "cut";
}> {}

/** How goodbots writes in the chats of one channel. */
export interface Interface {
  /** Posts it once, in several messages when it is long. One with buttons is one message, or refused. */
  readonly post: (chatId: string, post: Post) => Effect.Effect<PostId, NotPosted>;
  /** Puts `post` in the place of a message goodbots wrote. */
  readonly edit: (chatId: string, postId: PostId, post: Post) => Effect.Effect<void, NotPosted>;
  /** Shows for some seconds that an agent is writing. */
  readonly showWriting: (chatId: string) => Effect.Effect<void>;
}

export * as Messenger from "./messenger.ts";
