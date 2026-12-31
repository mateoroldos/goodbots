// @vitest-environment happy-dom
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import type { ComponentProps } from "svelte";
import { afterEach, assert, it, vi } from "vitest";
import { Button } from "@goodbots/ui/ui/button";
import { unreached } from "#lib/attempt.ts";
import { watchConnection } from "#lib/page/offline.svelte.ts";
import CreateProjectDialog from "./CreateProjectDialog.svelte";

afterEach(() => void vi.unstubAllGlobals());

type Trigger = ComponentProps<typeof CreateProjectDialog>["trigger"];

const trigger: Trigger = createRawSnippet<Parameters<Trigger>>((given) => ({
  render: () => "<div></div>",
  setup: (place) => {
    const button = mount(Button, { target: place, props: given().props });

    return () => void unmount(button);
  },
}));

const said = () => document.querySelector("[role=alert]")?.textContent.trim();

const open = () => {
  flushSync();
  document.querySelector<HTMLElement>("button")?.click();

  return vi.waitUntil(() => document.querySelector<HTMLInputElement>("input"));
};

const write = (field: HTMLInputElement, text: string) => {
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

it("opens empty, also once the page you last wrote in it on is gone", async () => {
  const first = mount(CreateProjectDialog, { target: document.body, props: { trigger } });

  write(await open(), "Trip to Rio");
  await unmount(first);
  await vi.waitUntil(() => document.querySelector("input") === null);

  const second = mount(CreateProjectDialog, { target: document.body, props: { trigger } });

  assert.strictEqual((await open()).value, "");

  await unmount(second);
});

it("says each time that goodbots can't be reached, also when it was back in between", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  let isConnected = $state(true);

  const stop = $effect.root(() =>
    watchConnection(
      () => Promise.resolve(),
      () => isConnected,
    ),
  );

  const dialog = mount(CreateProjectDialog, { target: document.body, props: { trigger } });

  const title = await open();

  write(title, "Trip to Rio");

  // A browser reads the method in lowercase, and happy-dom as it is written.
  title.form?.setAttribute("method", "post");

  const submit = () => title.form?.dispatchEvent(new SubmitEvent("submit", { cancelable: true }));

  submit();
  await vi.waitUntil(() => said() === unreached("Create it again"));

  isConnected = false;
  flushSync();
  isConnected = true;
  flushSync();
  assert.isUndefined(said());

  submit();
  await vi.waitUntil(() => said() === unreached("Create it again"));

  stop();
  await unmount(dialog);
});
