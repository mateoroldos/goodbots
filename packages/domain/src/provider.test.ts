import { expect, it } from "vitest";
import { ownerOf } from "./provider.ts";

it.each([
  ["sk-ant-api03-placeholder", "anthropic"],
  ["sk-or-v1-placeholder", "openrouter"],
  ["sk-proj-placeholder", "openai"],
  ["placeholder", undefined],
])("tells whose key %s is", (key, owner) => {
  expect(ownerOf(key)).toBe(owner);
});
