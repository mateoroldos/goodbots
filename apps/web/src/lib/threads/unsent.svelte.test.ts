import { error } from "@sveltejs/kit";
import { assert, it } from "vitest";
import { Unsent } from "./unsent.svelte.ts";

/** A message being written, and the field its words are in. */
const writing = (words: string) => {
  const field = { words, value: () => field.words, set: (next: string) => (field.words = next) };

  return { field, draft: new Unsent(field) };
};

it.each([
  ["taken", async () => true, { isSameId: false, words: "", projectId: undefined }],
  [
    "refused for what it says",
    async () => false,
    { isSameId: true, words: "Book it", projectId: "prj_rio" },
  ],
  [
    "lost on its way",
    () => Promise.reject(new TypeError("Failed to fetch")),
    { isSameId: true, words: "Book it", projectId: "prj_rio" },
  ],
  [
    "stored before you changed it",
    async () => error(422, "Taken"),
    { isSameId: false, words: "Book it", projectId: "prj_rio" },
  ],
])("a message that is %s keeps its id and words or not", async (_, submit, after) => {
  const { field, draft } = writing("Book it");
  const { messageId } = draft;
  draft.projectId = "prj_rio";

  await draft.send(submit).catch(() => undefined);

  assert.deepStrictEqual(
    {
      isSameId: draft.messageId === messageId,
      words: field.words,
      projectId: draft.projectId,
    },
    after,
  );
});

it.each([
  ["after the ones sent", "Book it\nAnd a car", "And a car"],
  ["in place of the ones sent", "Never mind", "Never mind"],
])("words written while it is on its way, %s, stay with their project", async (_, now, left) => {
  const { field, draft } = writing("Book it");
  draft.projectId = "prj_rio";

  await draft.send(async () => {
    field.set(now);

    return true;
  });

  assert.deepStrictEqual(
    { words: field.words, projectId: draft.projectId },
    { words: left, projectId: "prj_rio" },
  );
});

it("a project chosen while a message is on its way stays for the next one", async () => {
  const { draft } = writing("Book it");
  draft.projectId = "prj_rio";

  await draft.send(async () => {
    draft.projectId = "prj_lima";

    return true;
  });

  assert.strictEqual(draft.projectId, "prj_lima");
});

it("a file added while a message is on its way stays for the next one, and the ones sent go", async () => {
  const { draft } = writing("");
  const roof = { key: "1", name: "roof.jpg", id: "fil_1", isPicture: true };
  const wall = { key: "2", name: "wall.jpg", id: "fil_2", isPicture: true };
  draft.files.all = [roof];

  await draft.send(async () => {
    draft.files.all = [roof, wall];

    return true;
  });

  assert.deepStrictEqual(draft.files.all, [wall]);
});
