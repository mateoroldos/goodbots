import { expect, it } from "vitest";
import { zonesFrom } from "#lib/time/zones.ts";

const first = (yours: string | undefined, here: string) =>
  zonesFrom(yours, here)
    .slice(0, 3)
    .map(({ zone }) => zone);

it("starts on your zone, then the browser's, and names neither twice", () => {
  expect(first("America/Montevideo", "Europe/Madrid")).toEqual([
    "America/Montevideo",
    "Europe/Madrid",
    "Africa/Abidjan",
  ]);
  expect(first("Africa/Abidjan", "Africa/Abidjan")).toEqual([
    "Africa/Abidjan",
    "Africa/Accra",
    "America/Adak",
  ]);
  expect(first(undefined, "Europe/Madrid")[0]).toBe("Europe/Madrid");
});
