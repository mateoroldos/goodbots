import { expect, it } from "@effect/vitest";
import { addressOf } from "./address.ts";

it.each([
  [" https://example.org/a?b=c#d ", "https://example.org/a?b=c#d"],
  ["http://localhost:3000", "http://localhost:3000"],
  ["example.org/map", "https://example.org/map"],
  ["flights", undefined],
  ["javascript:alert(1.5)", undefined],
  ["mailto:sofi@example.org", undefined],
  ["ftp://example.org", undefined],
  ["", undefined],
])("reads %j as the address of a link", (typed, address) => {
  expect(addressOf(typed)).toBe(address);
});
