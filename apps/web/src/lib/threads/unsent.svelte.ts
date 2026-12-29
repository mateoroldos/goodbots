import { isHttpError } from "@sveltejs/kit";
import { UnsentFiles } from "#lib/files/unsent-files.svelte.ts";
import { nextMessageId } from "#lib/threads/message-id.ts";

/** Where a form keeps the words you write. */
export interface Words {
  readonly value: () => string | undefined;
  readonly set: (words: string) => void;
}

/** What goes with a message you are writing, its files among them. Its words, and a first message's agent, stay in its form's own fields. */
export class Unsent {
  /** One id until it is sent, so sending it again after a failure stores it once. */
  messageId = $state(nextMessageId());
  /** Where a first message starts its thread. A reply has none. */
  projectId = $state<string>();

  readonly files = new UnsentFiles();

  readonly #words: Words;

  constructor(words: Words) {
    this.#words = words;
  }

  /** Spaces alone are nothing to send. */
  get isEmpty() {
    return (this.#words.value() ?? "").trim() === "" && this.files.all.length === 0;
  }

  /** Sends it with `submit`, which says whether it was taken. Then only what you wrote meanwhile stays. */
  async send(submit: () => Promise<boolean>) {
    const sent = this.#words.value() ?? "";
    const { projectId } = this;
    const files = this.files.all;

    try {
      const isSent = await submit();

      if (isSent) {
        const written = this.#words.value() ?? "";
        const left = written.startsWith(sent) ? written.slice(sent.length).trimStart() : written;

        this.#words.set(left);
        this.files.all = this.files.all.filter((file) => !files.includes(file));
        this.files.refused = [];
        this.messageId = nextMessageId();

        // Another project chosen meanwhile is for your next message.
        if (this.isEmpty && this.projectId === projectId) {
          this.projectId = undefined;
        }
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
