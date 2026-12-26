import { TelegramBotApi } from "@effect/chat-telegram/TelegramBotApi";
import { TelegramChat } from "@effect/chat-telegram";
import type { Interface, NotPosted as NotPostedType, Post } from "@goodbots/core/messenger";
import { Messenger } from "@goodbots/core/messenger";
import { ApprovalId } from "@goodbots/domain/approval";
import { PostId } from "@goodbots/domain/channel";
import { Effect, Predicate } from "effect";
import type { ChatThread } from "effect/chat";
import { Chat, ChatInteraction, ChatMarkdown } from "effect/chat";
import type { ChatError } from "effect/chat/ChatError";

/** The buttons under an approval. Telegram holds 64 bytes for each, so their ids are short. */
export const approve = ChatInteraction.button("a", {
  label: "Approve",
  style: "primary",
  value: ApprovalId,
});

export const decline = ChatInteraction.button("d", { label: "Decline", value: ApprovalId });

/** The most messages an answer is split into, each up to 32,768 characters. A longer one is read in the web app. */
const mostParts = 10;

/** Whether Telegram takes nothing for this chat: you stopped the bot there, or never started it. */
const isClosed = ({ reason }: ChatError) =>
  (Predicate.isTagged(reason, "Forbidden") && reason.detail !== "cannot_edit") ||
  (Predicate.isTagged(reason, "NotFound") && reason.detail === "chat_not_found");

const whyNot = (error: ChatError): NotPostedType["why"] => {
  if (error.retry === "uncertain") {
    return "unsure";
  }

  return error.retry === "retry" ||
    isClosed(error) ||
    Predicate.isTagged(error.reason, "Unauthenticated")
    ? "later"
    : "refused";
};

/** Writes in Telegram's chats, and tells `onBlocked` whether the chat it last wrote in takes nothing. */
export const make = Effect.fnUntraced(function* (
  onBlocked: (isBlocked: boolean) => Effect.Effect<void>,
) {
  const api = yield* TelegramBotApi;
  const chat = yield* Chat.Chat;

  const notPosted = (error: ChatError) =>
    Effect.andThen(
      isClosed(error) ? onBlocked(true) : Effect.void,
      Effect.fail(new Messenger.NotPosted({ why: whyNot(error) })),
    );

  /** Posts it in one message: split, the buttons would stand under its end alone, and decide what is above it too. */
  const ask = (
    thread: ChatThread.ChatThread,
    markdown: string,
    { approvalId, approve: yes, decline: no }: NonNullable<Post["decides"]>,
  ) =>
    chat
      .post(thread, {
        markdown,
        actions: [approve.of(approvalId, { label: yes }), decline.of(approvalId, { label: no })],
      })
      .pipe(
        Effect.map(({ id }) => PostId.make(id)),
        Effect.catch(notPosted),
      );

  /** Posts it in as many messages as it takes, and gives the last. */
  const say = (thread: ChatThread.ChatThread, { markdown, replyTo }: Post) =>
    ChatMarkdown.post(thread, markdown, {
      maxParts: mostParts,
      replyTo: replyTo === undefined ? undefined : { messageId: replyTo },
    }).pipe(
      Effect.provideService(Chat.Chat, chat),
      Effect.catch(({ cause, posted }) => {
        // Past the most messages an answer takes, the rest is refused as one Telegram won't take.
        const failed = Predicate.isTagged(cause, "Chat")
          ? notPosted(cause.error)
          : Effect.fail(new Messenger.NotPosted({ why: "refused" }));

        // Its start is there, and would come twice if said again.
        return posted.length === 0
          ? failed
          : Effect.mapError(
              failed,
              ({ why }) => new Messenger.NotPosted({ why: why === "refused" ? "cut" : "unsure" }),
            );
      }),
      Effect.flatMap(({ parts }) => {
        const last = parts.at(-1);

        // Nothing but spaces has no part.
        return last === undefined
          ? Effect.fail(new Messenger.NotPosted({ why: "refused" }))
          : Effect.succeed(PostId.make(last.messageId));
      }),
    );

  return {
    // Core tries again itself, and stopping goodbots would wait for a retry here, as long as Telegram asks.
    post: (chatId, post) => {
      const thread = TelegramChat.thread(chatId);

      return Chat.withoutRetries(
        post.decides === undefined ? say(thread, post) : ask(thread, post.markdown, post.decides),
      ).pipe(Effect.tap(() => onBlocked(false)));
    },
    edit: (chatId, postId, { markdown }) =>
      Chat.withoutRetries(chat.edit(TelegramChat.thread(chatId), postId, { markdown })).pipe(
        Effect.catch(notPosted),
        Effect.asVoid,
      ),
    showWriting: (chatId) =>
      api
        .call("sendChatAction", { chat_id: Number(chatId), action: "typing" }, { retry: false })
        .pipe(Effect.ignore),
  } satisfies Interface;
});

export * as TelegramMessenger from "./telegram-messenger.ts";
