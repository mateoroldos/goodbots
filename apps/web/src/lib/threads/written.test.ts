import { FileId } from "@goodbots/domain/file";
import { Schema } from "effect";
import { assert, it } from "vitest";
import { isSomething, sent } from "./written.ts";

const message = Schema.toStandardSchemaV1(Schema.Struct(sent).check(isSomething));

const files = [FileId.fromUuid("0193a000-0000-7000-8000-000000000001")];

it("a message is sent without the spaces and line breaks around it", async () => {
  assert.deepStrictEqual(await message["~standard"].validate({ text: " Book it\nfor two \n" }), {
    value: { text: "Book it\nfor two" },
  });
});

it("a message of only spaces asks you to write one, unless it holds a file", async () => {
  const { issues } = await message["~standard"].validate({ text: " \n " });

  assert.deepStrictEqual(
    issues?.map(({ message, path }) => ({ message, path })),
    [{ message: "Write a message.", path: ["text"] }],
  );

  assert.deepStrictEqual(await message["~standard"].validate({ text: " \n ", files }), {
    value: { text: "", files },
  });
});
