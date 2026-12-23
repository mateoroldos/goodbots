import { expect, it } from "vitest";
import { needsModel } from "#lib/threads/needs-model.ts";

const signedOut = { status: "failed", failure: "signedOut" } as const;
const unreachable = { status: "failed", failure: "unreachable" } as const;
const done = { status: "done" } as const;

it.each([
  ["its key was refused", { turns: [done, signedOut], isSetUp: true }, true],
  ["nothing is set up, however the turn failed", { turns: [unreachable], isSetUp: false }, true],
  ["its provider is down", { turns: [unreachable], isSetUp: true }, false],
  ["a later message was answered", { turns: [signedOut, done], isSetUp: true }, false],
  ["no turn failed", { turns: [done], isSetUp: false }, false],
  ["the agent names its own", { turns: [signedOut], isSetUp: false, hasOwnModel: true }, false],
] as const)("a thread is judged when %s", (_, standing, needs) => {
  expect(needsModel({ hasOwnModel: false, ...standing })).toBe(needs);
});
