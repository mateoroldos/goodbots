import { afterEach, assert, it, vi } from "vitest";
import { byDay, midnight } from "./pages.ts";

afterEach(() => void vi.unstubAllEnvs());

it.each([
  ["America/Sao_Paulo", "2026-12-22T03:00:00.000Z"],
  ["Asia/Tokyo", "2026-12-22T15:00:00.000Z"],
])("today begins at midnight where you are, in %s", (zone, began) => {
  vi.stubEnv("TZ", zone);

  assert.strictEqual(new Date(midnight(Date.parse("2026-12-22T20:00:00Z"))).toISOString(), began);
});

/** An entry at a time of day where you are, as `time` names no zone. */
const at = (time: string) => ({ at: new Date(time).toISOString() });

it("names the two last days by word, and the others by date, with the year once it is another", () => {
  const now = new Date("2026-01-01T00:10:00").getTime();

  const days = byDay(
    [
      at("2026-01-01T00:05:00"),
      at("2025-12-31T23:59:00"),
      at("2025-12-31T00:01:00"),
      at("2025-12-30T23:59:00"),
    ],
    now,
  );

  assert.deepStrictEqual(
    days.map(([, lines]) => lines.length),
    [1, 2, 1],
  );
  assert.deepStrictEqual(
    days.slice(0, 2).map(([name]) => name),
    ["Today", "Yesterday"],
  );
  assert.include(days[2]?.[0], "2025");
});
