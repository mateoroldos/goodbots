// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { assert, it, onTestFinished } from "vitest";
import { unreached } from "#lib/attempt.ts";
import Failure from "./Failure.svelte";
import { watchConnection } from "./offline.svelte.ts";

const said = () => document.querySelector("[role=alert]")?.textContent;

it("drops that goodbots can't be reached once it is back, until a try fails again, and keeps any other failure", () => {
  let isConnected = $state(true);

  const given = $state<{ why: string | undefined; reads: number }>({
    why: unreached("Save again"),
    reads: 0,
  });

  const props = {
    // As in a list, where a row is given it anew each time the list is read.
    get why() {
      return given.reads < 0 ? undefined : given.why;
    },
  };

  const stop = $effect.root(() =>
    watchConnection(
      () => Promise.resolve(),
      () => isConnected,
    ),
  );

  const shown = mount(Failure, { target: document.body, props });

  onTestFinished(() => {
    stop();

    return unmount(shown);
  });

  const fail = (why: string) => {
    given.why = undefined;
    flushSync();
    given.why = why;
    flushSync();
  };

  const dropAndReturn = () => {
    isConnected = false;
    flushSync();
    isConnected = true;
    flushSync();
  };

  flushSync();
  assert.strictEqual(said(), unreached("Save again"));

  dropAndReturn();
  assert.isUndefined(said());

  given.reads += 1;
  flushSync();
  assert.isUndefined(said());

  fail(unreached("Save again"));
  assert.strictEqual(said(), unreached("Save again"));

  dropAndReturn();
  given.why = unreached("Send again");
  flushSync();
  assert.strictEqual(said(), unreached("Send again"));

  fail("That title is taken.");
  dropAndReturn();
  assert.strictEqual(said(), "That title is taken.");
});
