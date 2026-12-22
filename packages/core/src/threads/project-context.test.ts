import { assert, it } from "@effect/vitest";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import { Array, DateTime, Option } from "effect";
import { ProjectContext } from "./project-context.ts";

const noon = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

/** The nth of ten memories, each 499 characters long. */
const memoryOf = (n: number) =>
  Memory.make({
    id: MemoryId.make(`mem_00000000-0000-7000-8000-00000000000${n}`),
    text: `${n}${"x".repeat(498)}`,
    createdAt: noon,
    updatedAt: noon,
  });

it("tells the newest notes that fit its cap, oldest first, and counts the older ones it leaves out", () => {
  const lines = ProjectContext.of(Option.none(), Array.makeBy(10, memoryOf)).split("\n");

  assert.deepStrictEqual(
    Array.map(lines.slice(1), (line) => line.slice(0, 46)),
    [
      "- mem_00000000-0000-7000-8000-000000000003: 3x",
      "- mem_00000000-0000-7000-8000-000000000004: 4x",
      "- mem_00000000-0000-7000-8000-000000000005: 5x",
      "- mem_00000000-0000-7000-8000-000000000006: 6x",
      "- mem_00000000-0000-7000-8000-000000000007: 7x",
      "- mem_00000000-0000-7000-8000-000000000008: 8x",
      "- mem_00000000-0000-7000-8000-000000000009: 9x",
      "3 older notes are left out: the list is full.",
    ],
  );
});
