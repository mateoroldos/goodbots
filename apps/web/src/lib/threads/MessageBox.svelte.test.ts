// @vitest-environment happy-dom
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { assert, it } from "vitest";
import MessageBox from "./MessageBox.svelte";
import { startThread } from "./threads.remote.ts";
import { Unsent } from "./unsent.svelte.ts";

it("words written before the page's scripts load can be sent, as another message than the draft's", async () => {
  const draft = new Unsent(startThread.fields.text);
  const { messageId } = draft;
  startThread.fields.text.set("Rent a car");

  const box = mount(MessageBox, {
    target: document.body,
    props: {
      form: startThread,
      draft,
      agentId: undefined,
      label: "First message",
      placeholder: "Ask something",
      children: createRawSnippet(() => ({ render: () => "<span></span>" })),
    },
  });

  // As the page finds it: the browser has the words, and no key is heard.
  Object.assign(document.querySelector("textarea") ?? {}, { value: "Book it" });
  flushSync();

  assert.strictEqual(startThread.fields.text.value(), "Book it");
  assert.notStrictEqual(draft.messageId, messageId);

  await unmount(box);
});
