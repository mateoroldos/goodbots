import { expect, it } from "vitest";
import { isFirstRun } from "#lib/first-run/is-first-run.ts";

it.each([
  [0, 0, true],
  [1, 0, true],
  [2, 0, false],
  [1, 1, false],
  [0, 1, false],
])("with %i agents and %i threads, Home shows the first run: %s", (agents, threads, shows) => {
  const install = {
    agents: Array.from({ length: agents }),
    threads: Array.from({ length: threads }),
  };

  expect(isFirstRun(install)).toBe(shows);
});
