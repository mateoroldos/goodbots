// @vitest-environment happy-dom
import { flushSync, settled } from "svelte";
import { assert, it } from "vitest";
import {
  afterActivity,
  afterBot,
  afterDates,
  afterTries,
  afterTurns,
} from "./after-activity.svelte.ts";

/** Follows a count that starts at 1, over a read that is `ready` when the page still has it, and gives how often it refreshed. */
const following = (ready = false, after = afterActivity) => {
  const install = $state({
    run: "one",
    activity: 1,
    broken: new Array<string>(),
    tries: 0,
    bot: "off",
    dates: 0,
    working: new Array<string>(),
  });

  let refreshes = 0;

  const stop = $effect.root(() =>
    after(
      () => [
        {
          ready,
          refresh: async () => {
            refreshes += 1;
          },
        },
      ],
      () => install,
    ),
  );

  return { install, stop, refreshes: () => refreshes };
};

it("reads again after each change, and not before one", () => {
  const { install, stop, refreshes } = following();

  flushSync();
  assert.strictEqual(refreshes(), 0);

  flushSync(() => (install.activity = 2));
  assert.strictEqual(refreshes(), 1);

  // After a restart, the count can be the one it had.
  flushSync(() => (install.run = "two"));
  assert.strictEqual(refreshes(), 2);

  // An agent's file, edited by hand.
  flushSync(() => (install.broken = ["agents/randal.md"]));
  assert.strictEqual(refreshes(), 3);

  // goodbots tried a connection: only what says how one stands reads again.
  flushSync(() => (install.tries = 1));
  assert.strictEqual(refreshes(), 3);

  flushSync(() => (install.bot = "taken"));
  assert.strictEqual(refreshes(), 3);

  stop();
});

it("reads how a connection stands again after each try", () => {
  const { install, stop, refreshes } = following(false, afterTries);

  flushSync();
  flushSync(() => (install.tries = 1));
  assert.strictEqual(refreshes(), 1);

  stop();
});

it("reads what comes with a message again once an agent goes to work", () => {
  const { install, stop, refreshes } = following(false, afterTurns);

  flushSync();
  flushSync(() => (install.working = ["thr_1"]));
  assert.strictEqual(refreshes(), 1);

  stop();
});

it("reads how schedules stand again after each date, and once a run starts or ends", () => {
  const { install, stop, refreshes } = following(false, afterDates);

  flushSync();
  flushSync(() => (install.dates = 1));
  assert.strictEqual(refreshes(), 1);

  flushSync(() => (install.working = ["thr_1"]));
  assert.strictEqual(refreshes(), 2);

  stop();
});

it("reads again after a change that lands while the page still loads", () => {
  const { install, stop, refreshes } = following();

  install.activity = 2;
  flushSync();
  assert.strictEqual(refreshes(), 1);

  stop();
});

it("reads again what is left of an earlier visit, once the page stands", async () => {
  const { stop, refreshes } = following(true);

  flushSync();
  assert.strictEqual(refreshes(), 0);

  await settled();
  assert.strictEqual(refreshes(), 1);

  stop();
});

it("reads again what is left of an earlier visit when the page turns to it", async () => {
  const visited = $state({ project: "rio" });
  const refreshed: Array<string> = [];

  const stop = $effect.root(() =>
    afterActivity(
      () => {
        const { project } = visited;

        return [{ ready: project === "lima", refresh: async () => void refreshed.push(project) }];
      },
      () => ({ run: "one", activity: 1, broken: [], tries: 0, bot: "off", dates: 0, working: [] }),
    ),
  );

  flushSync();
  flushSync(() => (visited.project = "lima"));
  await settled();
  assert.deepStrictEqual(refreshed, ["lima"]);

  stop();
});

it("reads how your chat stands again as its bot changes", () => {
  const { install, stop, refreshes } = following(false, afterBot);

  flushSync();
  flushSync(() => (install.bot = "taken"));
  assert.strictEqual(refreshes(), 1);

  stop();
});
