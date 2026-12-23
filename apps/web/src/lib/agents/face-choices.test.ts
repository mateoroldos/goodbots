import { assert, it } from "@effect/vitest";
import { Face } from "@goodbots/domain/face";
import { Schema } from "effect";
import { choicesOf, parts, shuffled } from "./face-choices.ts";

const isFace = Schema.is(Face);

it("every choice for a face, of either kind, is a face an agent's file can hold", () => {
  const start: Face = { kind: "human", skin: "tan", tee: "red", background: "blue", head: "cap" };

  const each = choicesOf
    .kind(start)
    .flatMap((face) => parts.flatMap((part) => choicesOf[part](face)));

  assert.deepStrictEqual(
    each.filter((face) => !isFace(face)),
    [],
  );
  assert.isTrue(isFace(shuffled()));
});
