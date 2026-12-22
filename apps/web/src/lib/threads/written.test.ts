import { Schema } from "effect";
import { assert, it } from "vitest";
import { Written } from "./written.ts";

const written = Schema.toStandardSchemaV1(Written);

it("a message is sent without the spaces and line breaks around it", async () => {
  assert.deepStrictEqual(await written["~standard"].validate(" Book it\nfor two \n"), {
    value: "Book it\nfor two",
  });
});

it("a message of only spaces asks you to write one", async () => {
  const { issues } = await written["~standard"].validate(" \n ");

  assert.deepStrictEqual(
    issues?.map(({ message }) => message),
    ["Write a message."],
  );
});
