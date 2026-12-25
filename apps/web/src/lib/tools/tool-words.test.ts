import { expect, it } from "vitest";
import { toolWords } from "./tool-words.ts";

it.each([
  ["linear__create_issue", { words: "Create issue", of: "Linear" }],
  ["my-notes__notion-search", { words: "Notion search", of: "My notes" }],
  ["linear__getIssue", { words: "Get issue", of: "Linear" }],
  ["create-invoice", { words: "Create invoice", of: undefined }],
  ["linear__issue__create", undefined],
  ["linear__API-post", undefined],
  ["goodbots__remember", undefined],
  ["your-tool__pay", undefined],
  ["Bash", undefined],
  ["WebFetch", undefined],
])("%s reads as %o", (name, words) => {
  expect(toolWords(name)).toEqual(words);
});
