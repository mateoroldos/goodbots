import { assert, it } from "@effect/vitest";
import { nextPage } from "./next-page.ts";

it.each([
  ["/threads/thr_1", "/threads/thr_1"],
  ["/memory?x=1#y", "/memory"],
  ["https://evil.example/tools", "/"],
  ["//evil.example/tools", "/"],
  ["/.//evil.example/tools", "/"],
  ["https://goodbots.example//evil.example/tools", "/"],
  [String.raw`/\evil.example/tools`, "/"],
  ["javascript:alert(1)", "/"],
  ["https://", "/"],
])("%s leads to %s", (asked, expected) => {
  assert.strictEqual(nextPage(asked, "https://goodbots.example"), expected);
});
