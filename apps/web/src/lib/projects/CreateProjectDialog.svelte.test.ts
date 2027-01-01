// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, it, vi } from "vitest";
import { unreached } from "#lib/attempt.ts";
import { watchConnection } from "#lib/page/offline.svelte.ts";
import CreateProjectDialog from "./CreateProjectDialog.svelte";

afterEach(() => void vi.unstubAllGlobals());

const said = () => document.querySelector("[role=alert]")?.textContent.trim();

it("says each time that goodbots can't be reached, also when it was back in between", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  let isConnected = $state(true);

  const stop = $effect.root(() =>
    watchConnection(
      () => Promise.resolve(),
      () => isConnected,
    ),
  );

  const dialog = mount(CreateProjectDialog, { target: document.body });

  flushSync();
  document.querySelector<HTMLElement>("button")?.click();

  const title = await vi.waitUntil(() => document.querySelector<HTMLInputElement>("input"));

  title.value = "Trip to Rio";
  title.dispatchEvent(new Event("input", { bubbles: true }));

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
