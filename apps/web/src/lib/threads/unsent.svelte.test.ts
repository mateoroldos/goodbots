import { error } from "@sveltejs/kit";
import { assert, it } from "vitest";
import { Unsent } from "./unsent.svelte.ts";

it.each([
  ["taken", async () => true, { isSameId: false, projectId: undefined }],
  ["refused for what it says", async () => false, { isSameId: true, projectId: "prj_rio" }],
  [
    "lost on its way",
    () => Promise.reject(new TypeError("Failed to fetch")),
    { isSameId: true, projectId: "prj_rio" },
  ],
  [
    "stored before you changed it",
    async () => error(422, "Taken"),
    { isSameId: false, projectId: "prj_rio" },
  ],
])("a first message that is %s keeps its id or gets another", async (_, submit, after) => {
  const draft = new Unsent();
  const { messageId } = draft;
  draft.projectId = "prj_rio";

  await draft.send(submit).catch(() => undefined);

  assert.deepStrictEqual(
    { isSameId: draft.messageId === messageId, projectId: draft.projectId },
    after,
  );
});
