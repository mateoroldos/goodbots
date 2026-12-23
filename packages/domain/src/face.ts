import { Schema } from "effect";
import { backgrounds, clothes, eyes, faces, heads, kinds, skins, tees } from "./face-parts.ts";

export const Skin = Schema.Literals([...skins.human, ...skins.alien, ...skins.robot]);

export type Skin = typeof Skin.Type;

/** An agent's face, as the parts it is drawn from. Without clothes it wears a plain tee, the one thing `tee` colors. */
export const Face = Schema.Struct({
  kind: Schema.Literals(kinds),
  head: Schema.optionalKey(Schema.Literals(heads)),
  eyes: Schema.optionalKey(Schema.Literals(eyes)),
  face: Schema.optionalKey(Schema.Literals(faces)),
  clothes: Schema.optionalKey(Schema.Literals(clothes)),
  skin: Skin,
  tee: Schema.Literals(tees),
  background: Schema.Literals(backgrounds),
}).check(
  Schema.makeFilter(({ kind, skin }) =>
    skins[kind].some((color: Skin) => color === skin)
      ? undefined
      : `The kind ${kind} has no ${skin} skin.`,
  ),
);

export type Face = typeof Face.Type;
