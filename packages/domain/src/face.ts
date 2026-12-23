import { Schema } from "effect";

/** What a face can be drawn from, by the names an agent's file gives them. A new kind also needs its `skins`. */
export const kinds = ["human", "alien", "robot"] as const;

export type Kind = (typeof kinds)[number];

export const heads = [
  "cap",
  "beanie",
  "headphones",
  "afro",
  "mohawk",
  "longhair",
  "bun",
  "cowboy",
  "propeller",
] as const;

export const eyes = ["sunglasses", "roundglasses", "visor", "eyepatch", "glasses3d"] as const;

export const faces = ["beard", "handlebar", "grin", "scar"] as const;

export const clothes = ["tracksuit", "hoodie", "hawaiian", "suit", "armor"] as const;

/** The colors of each kind's skin: a kind has its own. */
export const skins = {
  human: ["amber", "peach", "tan", "brown", "umber", "espresso"],
  alien: ["lime", "mint", "sky", "violet", "silver", "moss"],
  robot: ["cobalt", "steel", "chrome", "brass", "red", "graphite"],
} as const satisfies Record<Kind, ReadonlyArray<string>>;

export const Skin = Schema.Literals([...skins.human, ...skins.alien, ...skins.robot]);

export type Skin = typeof Skin.Type;

export const tees = ["grey", "white", "red", "blue", "yellow"] as const;

export const backgrounds = ["orange", "blue", "green", "purple", "black", "cream"] as const;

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
