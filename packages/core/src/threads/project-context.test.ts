import { assert, it } from "@effect/vitest";
import { Given } from "@goodbots/domain/given";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import { Array, DateTime, Option } from "effect";
import { Origin } from "@goodbots/domain/origin";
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
  const lines = ProjectContext.of(Option.none(), Array.makeBy(10, memoryOf)).text.split("\n");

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

/** The nth memory, saved after a search. */
const outsideOf = (n: number) =>
  Memory.make({ ...memoryOf(n), origins: [Origin.cases.Tool.make({ name: "WebSearch" })] });

it("tells the agent to follow only what no outside text is behind, also once you said the rest is correct", () => {
  const { text } = ProjectContext.of(Option.none(), [
    memoryOf(1),
    outsideOf(2),
    { ...outsideOf(3), checkedAt: noon },
    memoryOf(4),
  ]);

  assert.deepStrictEqual(
    Array.map(text.split("\n"), (line) => line.slice(0, 45)),
    [
      "What the user told agents in earlier threads.",
      "- mem_00000000-0000-7000-8000-000000000001: 1",
      "- mem_00000000-0000-7000-8000-000000000004: 4",
      "Notes saved after reading text from outside g",
      "- mem_00000000-0000-7000-8000-000000000002: 2",
      "- mem_00000000-0000-7000-8000-000000000003: 3",
    ],
  );
});

it("a full list of notes with outside text behind them leaves out none of the others", () => {
  const { text } = ProjectContext.of(Option.none(), [
    memoryOf(0),
    ...Array.map([1, 2, 3, 4, 5, 6, 7, 8, 9], outsideOf),
  ]);

  assert.include(text, `: ${memoryOf(0).text}`);
});

it("names the notes with outside text behind them that it tells, not one it leaves out or that you said is correct", () => {
  const { given } = ProjectContext.of(Option.none(), [
    outsideOf(0),
    ...Array.map([1, 2, 3, 4, 5, 6], (n) => ({ ...outsideOf(n), checkedAt: noon })),
    memoryOf(8),
    outsideOf(7),
  ]);

  assert.deepStrictEqual(given, [
    Given.cases.Memory.make({
      memoryId: outsideOf(7).id,
      origins: [Origin.cases.Tool.make({ name: "WebSearch" })],
    }),
  ]);
});

it("tells the same words again only when they have outside text behind them that it didn't tell of", () => {
  const marked = ProjectContext.of(Option.none(), [outsideOf(1)]);
  const checked = ProjectContext.of(Option.none(), [{ ...outsideOf(1), checkedAt: noon }]);

  assert.deepStrictEqual(ProjectContext.next(Option.some(checked), marked), Option.some(marked));
  assert.deepStrictEqual(ProjectContext.next(Option.some(marked), checked), Option.none());
  assert.deepStrictEqual(ProjectContext.next(Option.some(marked), marked), Option.none());
});
