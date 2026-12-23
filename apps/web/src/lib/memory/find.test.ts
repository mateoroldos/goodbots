import { expect, it } from "vitest";
import { matching } from "#lib/memory/find.ts";

const memories = [
  { text: "Sofi flies from Córdoba, not Buenos Aires" },
  { text: "The budget is about USD 900 each" },
];

const found = (words: string) => matching(memories, words).map(({ text }) => text);

it("finds a memory by its words in any order, whatever their accents and capitals", () => {
  expect(found("  cordoba SOFI ")).toEqual(["Sofi flies from Córdoba, not Buenos Aires"]);
  expect(found("usd")).toEqual(["The budget is about USD 900 each"]);
  expect(found("Sofi budget")).toEqual([]);
  expect(found(" ")).toHaveLength(2);
});
