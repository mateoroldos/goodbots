// @vitest-environment happy-dom
import { createRawSnippet, mount, settled, unmount } from "svelte";
import { assert, it, onTestFinished } from "vitest";
import NotRead from "./NotRead.svelte";

const again = async () => {
  document.querySelector("button")?.click();
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
  await settled();
};

it("stays while a read fails again, and hands over once all of them are read", async () => {
  let isDown = true;
  let shows = 0;

  const query = {
    refresh: () => (isDown ? Promise.reject(new Error("down")) : Promise.resolve()),
  };

  const shown = mount(NotRead, {
    target: document.body,
    props: {
      queries: () => [{ refresh: () => Promise.resolve() }, query],
      onread: () => (shows += 1),
      children: createRawSnippet(() => ({ render: () => "<span>Couldn't read it.</span>" })),
    },
  });

  onTestFinished(() => unmount(shown));

  await again();
  assert.strictEqual(shows, 0);
  assert.strictEqual(document.querySelector("[role=alert]")?.textContent, "Couldn't read it.");
  assert.strictEqual(document.querySelector("button")?.getAttribute("aria-busy"), "false");

  isDown = false;
  await again();
  assert.strictEqual(shows, 1);
});
