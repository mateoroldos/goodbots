import { expect, it } from "vitest";
import { isChanged } from "#lib/agents/is-changed.ts";

const face = { kind: "alien", skin: "lime", tee: "red", background: "blue" } as const;
const start = { name: "Ada", instructions: "You plan trips.", face };

it.each([
  ["nothing", {}, false],
  ["space around the words", { name: " Ada ", instructions: "You plan trips.\n" }, false],
  ["the same face chosen again", { face: { ...face } }, false],
  ["the name", { name: "Al" }, true],
  ["a word", { instructions: "You plan big trips." }, true],
  ["the face", { face: { ...face, tee: "blue" } }, true],
] as const)("an agent with %s changed: %s", (_, changes, expected) => {
  expect(isChanged(start, { ...start, ...changes })).toBe(expected);
});
