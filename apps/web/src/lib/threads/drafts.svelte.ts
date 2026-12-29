import { browser } from "$app/env";
import { MessageId } from "@goodbots/domain/message";
import { Schema } from "effect";
import { sendMessage, startThread } from "#lib/threads/threads.remote.ts";
import type { Words } from "#lib/threads/unsent.svelte.ts";
import { Unsent } from "#lib/threads/unsent.svelte.ts";

/** A message you are writing. Its id goes with its words, so sending it again after a reload stores it once. */
const Kept = Schema.fromJsonString(
  Schema.Struct({
    messageId: MessageId,
    text: Schema.String,
    agentId: Schema.optional(Schema.String),
    projectId: Schema.optional(Schema.String),
    files: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        isPicture: Schema.Boolean,
        note: Schema.optional(Schema.String),
      }),
    ),
  }),
);

/**
 * Restores what you were writing before a reload, then keeps it as you write. In `sessionStorage`, as two tabs
 * sharing a draft would send different words with one id.
 */
const keep = (name: string, draft: Unsent, fields: { text: Words; agentId?: Words }) => {
  const key = `draft:${name}`;

  // In a root of its own, as it outlives the page that made it. On the server it does nothing.
  $effect.root(() => {
    try {
      const { messageId, text, agentId, projectId, files } = Schema.decodeUnknownSync(Kept)(
        sessionStorage.getItem(key),
      );

      draft.messageId = messageId;
      draft.projectId = projectId;
      draft.files.all = files.map((file) => ({ ...file, key: file.id }));
      fields.text.set(text);

      if (agentId !== undefined) {
        fields.agentId?.set(agentId);
      }
    } catch {
      // Nothing kept, nothing we can read, or a browser that keeps nothing: the box starts empty.
    }

    $effect(() => {
      const { messageId, projectId } = draft;
      const text = fields.text.value() ?? "";
      const agentId = fields.agentId?.value();

      const files = draft.files.all.flatMap(({ id, name, isPicture, note }) =>
        id === undefined ? [] : [{ id, name, isPicture, note }],
      );

      try {
        if (text.trim() === "" && files.length === 0) {
          sessionStorage.removeItem(key);
        } else {
          sessionStorage.setItem(
            key,
            JSON.stringify({ messageId, text, agentId, projectId, files }),
          );
        }
      } catch {
        // Blocked or full: the draft still stays until a reload.
      }
    });
  });

  return draft;
};

const newFirst = () => keep("first", new Unsent(startThread.fields.text), startThread.fields);

const newReply = (threadId: string) => {
  const form = sendMessage.for(threadId);

  return { form, unsent: keep(threadId, new Unsent(form.fields.text), form.fields) };
};

let first: Unsent | undefined;
const replies: Record<string, ReturnType<typeof newReply>> = {};

// Both stay for as long as the tab is open, also through a reload. The server keeps none between requests.

/** Your next thread's first message, on whichever page you write it. */
export const unsentFirst = () => (browser ? (first ??= newFirst()) : newFirst());

/** Whether you are writing it. */
export const isWritingFirst = () => !unsentFirst().isEmpty;

/** Your next message in a thread, with the form that sends it. */
export const unsentReply = (threadId: string) => {
  if (!browser) {
    return newReply(threadId);
  }

  // In a root of its own: what a form derives would stop with the page that made it.
  $effect.root(() => {
    replies[threadId] ??= newReply(threadId);
  });

  return replies[threadId] ?? newReply(threadId);
};
