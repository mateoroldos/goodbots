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

export const tees = ["grey", "white", "red", "blue", "yellow"] as const;

export const backgrounds = [
  "orange",
  "blue",
  "green",
  "purple",
  "pink",
  "yellow",
  "black",
  "cream",
] as const;
