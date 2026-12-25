import type { Schema } from "effect";
import { expect, it } from "vitest";
import { paramsInLine } from "./about.ts";

const params: ReadonlyArray<readonly [Schema.JsonObject, string | undefined]> = [
  [{ from: "me@x.com", to: "all@x.com", copies: 2 }, 'from "me@x.com", to "all@x.com", copies 2'],
  [{ command: ["rm", "-r", "old"] }, 'command ["rm","-r","old"]'],
  // Neither a value nor a name can pass for another param.
  [{ note: 'hi", amount 5' }, String.raw`note "hi\", amount 5"`],
  [{ 'to "me", cc': "all" }, String.raw`"to \"me\", cc" "all"`],
  [{}, undefined],
];

it.each(params)("the params %j read as %s", (given, line) => {
  expect(paramsInLine(given)).toBe(line);
});
