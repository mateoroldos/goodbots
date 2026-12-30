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

/**
 * What `make` gives for each `name`, for as long as the tab is open, also through a reload. The server keeps none between
 * requests.
 */
const forTab = <Draft>(make: (name: string) => Draft) => {
  const all: Record<string, Draft> = {};

  const of = (name: string) => {
    if (!browser) {
      return make(name);
    }

    // In a root of its own: what a form derives would stop with the page that made it.
    $effect.root(() => {
      all[name] ??= make(name);
    });

    return all[name] ?? make(name);
  };

  return { of, all };
};

/** By the project whose pages it is on, or "" for the one that all other pages share. */
const firsts = forTab((projectId) => {
  const form = projectId === "" ? startThread : startThread.for(projectId);

  return { form, unsent: keep(`first:${projectId}`, new Unsent(form.fields.text), form.fields) };
});

/**
 * Your next thread's first message, with the form that sends it. The pages of a project have one for that project alone.
 * Every other page shares one, which you can start in any project.
 */
export const unsentFirst = (projectId = "") => firsts.of(projectId);

/** Whether a thread you started, from whichever page, hasn't opened yet. */
export const isStarting = () => Object.values(firsts.all).some(({ form }) => form.pending > 0);

const replies = forTab((threadId) => {
  const form = sendMessage.for(threadId);

  return { form, unsent: keep(threadId, new Unsent(form.fields.text), form.fields) };
});

/** Your next message in a thread, with the form that sends it. */
export const unsentReply = replies.of;
