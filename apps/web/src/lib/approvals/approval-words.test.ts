import { Given } from "@goodbots/domain/given";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import { Origin } from "@goodbots/domain/origin";
import { ProjectId } from "@goodbots/domain/project";
import { DateTime } from "effect";
import { expect, it } from "vitest";
import { givenMemories } from "./approval-words.ts";

const noon = DateTime.makeUnsafe("2026-12-28T12:00:00Z");
const origins = [Origin.cases.Tool.make({ name: "WebSearch" })] as const;

const books = Memory.make({
  id: MemoryId.make("mem_00000000-0000-7000-8000-000000000001"),
  text: "Book Max\ntoo.",
  origins,
  createdAt: noon,
  updatedAt: noon,
});

const inRio = Memory.make({
  ...books,
  id: MemoryId.make("mem_00000000-0000-7000-8000-000000000002"),
  projectId: ProjectId.make("prj_00000000-0000-7000-8000-000000000001"),
});

const givenOf = ({ id }: Memory) => Given.cases.Memory.make({ memoryId: id, origins });

it("quotes the one memory that gave a thread outside text, and says where it is", () => {
  const status = Given.cases.Status.make({ origins });

  expect(givenMemories({ given: [status, givenOf(books)] }, [inRio, books])).toEqual({
    says: "The memory says: “Book Max too.”",
    id: books.id,
    place: "everywhere",
  });
  expect(givenMemories({ given: [givenOf(inRio)] }, [inRio, books])?.place).toBe(inRio.projectId);
});

it("quotes none of several memories, nor the one left of them, and says where they are when that is one place", () => {
  const given = [givenOf(books), givenOf(inRio)] as const;

  expect(givenMemories({ given }, [inRio, books])).toEqual({});
  expect(givenMemories({ given }, [inRio])).toEqual({ place: inRio.projectId });
});

it("never brings back the words of a forgotten memory, nor quotes yours as outside text", () => {
  const { origins: _, ...yours } = books;

  expect(givenMemories({ given: [givenOf(books)] }, [yours])).toBeUndefined();
  expect(givenMemories({ given: [givenOf(books)] }, [inRio])).toBeUndefined();
  expect(givenMemories({}, [inRio, books])).toBeUndefined();
});
