import { browser } from "$app/env";
import { sendMessage, startThread } from "#lib/threads/threads.remote.ts";
import { Unsent } from "#lib/threads/unsent.svelte.ts";

const newFirst = () => new Unsent(startThread.fields.text);

const newReply = (threadId: string) => {
  const form = sendMessage.for(threadId);

  return { form, unsent: new Unsent(form.fields.text) };
};

let first: Unsent | undefined;
const replies: Record<string, ReturnType<typeof newReply>> = {};

// Both stay for as long as the tab is open. The server keeps none between requests.

/** Your next thread's first message, on whichever page you write it. */
export const unsentFirst = () => (browser ? (first ??= newFirst()) : newFirst());

/** Whether you are writing it: spaces alone are nothing to send. */
export const isWritingFirst = () => (startThread.fields.text.value() ?? "").trim() !== "";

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
