import { assert, it } from "vitest";
import { pastedFiles } from "./pasted-files.ts";

const picture = new File(["a"], "image.png");

it.each([
  ["a screenshot", "", [picture]],
  ["a file copied by its name", "image.png", [picture]],
  ["cells of a spreadsheet, with their picture", "Rent\t900", []],
])("a paste of %s gives its files or its words", (_, words, expected) => {
  assert.deepStrictEqual(pastedFiles({ files: [picture], getData: () => words }), expected);
});
