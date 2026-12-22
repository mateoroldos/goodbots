import { browser } from "$app/env";
import { isHttpError } from "@sveltejs/kit";
import { nextMessageId } from "#lib/threads/message-id.ts";

/** What goes with the first message you are writing: its text and its agent stay in `startThread`'s own fields. */
export class Unsent {
  /** One id until it is sent, so sending it again after a failure starts one thread, not two. */
  messageId = $state(nextMessageId());
  projectId = $state<string>();

  /** Sends it with `submit`, which says whether it was taken, and starts afresh once it was. */
  async send(submit: () => Promise<boolean>) {
    try {
      const isSent = await submit();

      if (isSent) {
        this.messageId = nextMessageId();
        this.projectId = undefined;
      }

      return isSent;
    } catch (error) {
      // It was stored after all, before you changed it: what you have now is another message.
      if (isHttpError(error, 422)) {
        this.messageId = nextMessageId();
      }

      throw error;
    }
  }
}

const yours = new Unsent();

/** Yours for as long as the tab is open, on whichever page you write it. The server keeps none between requests. */
export const unsent = () => (browser ? yours : new Unsent());
