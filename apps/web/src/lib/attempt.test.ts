import { error } from "@sveltejs/kit";
import { afterEach, expect, it, vi } from "vitest";
import { attempt, isReached } from "./attempt.ts";

afterEach(() => vi.unstubAllGlobals());

/** What a try says that was answered with `status` and `message`. */
const saysOf = (status: number, message: string) =>
  attempt(async () => error(status, message), "Save again");

it("says what goodbots answered, but never the words of one that is away or of a proxy that couldn't reach it", async () => {
  expect(await saysOf(409, "It's gone.")).toBe("It's gone.");
  expect(await saysOf(503, "goodbots stopped before it finished this request.")).toContain(
    "Couldn't reach goodbots.",
  );
  expect(await saysOf(502, "")).toBe("Couldn't reach goodbots. Save again once it's back.");
  expect(await saysOf(504, "Gateway Timeout")).toContain("Couldn't reach goodbots.");
});

it.each([
  ["goodbots is well", () => Promise.resolve(new Response()), true],
  [
    "a proxy answers in its place",
    () => Promise.resolve(new Response(null, { status: 503 })),
    false,
  ],
  ["nothing answers", () => Promise.reject(new TypeError("Failed to fetch")), false],
])("asks whether goodbots can be reached: %s", async (_, answer, isTrue) => {
  vi.stubGlobal("fetch", answer);

  expect(await isReached()).toBe(isTrue);
});
