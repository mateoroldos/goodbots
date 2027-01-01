/// <reference types="vite/client" />
import type { Face, Skin } from "@goodbots/domain/face";
import type { Kind } from "@goodbots/domain/face-parts";

/**
 * Every layer is a 128x128 PNG on one grid. The base's tee and skin are layers of their own, to tint. A kind other than
 * human has a folder, with its base and the parts redrawn for it; every other part is the human one.
 */
const files = import.meta.glob<string>("./face/**/*.png", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

type Rgb = readonly [red: number, green: number, blue: number];

const skins: Readonly<Record<Skin, Rgb>> = {
  amber: [243, 128, 57],
  peach: [242, 194, 155],
  tan: [217, 154, 108],
  brown: [168, 103, 63],
  umber: [107, 63, 38],
  espresso: [63, 36, 24],
  lime: [139, 224, 78],
  mint: [123, 212, 123],
  sky: [95, 184, 232],
  violet: [180, 139, 232],
  silver: [154, 163, 173],
  moss: [63, 143, 90],
  cobalt: [3, 105, 252],
  steel: [95, 143, 216],
  chrome: [192, 198, 207],
  brass: [224, 177, 0],
  red: [216, 72, 58],
  graphite: [58, 63, 71],
};

const tees: Readonly<Record<Face["tee"], Rgb>> = {
  grey: [65, 65, 65],
  white: [232, 232, 232],
  red: [192, 57, 43],
  blue: [42, 111, 219],
  yellow: [224, 177, 0],
};

const backgrounds: Readonly<Record<Face["background"], Rgb>> = {
  orange: [255, 90, 0],
  blue: [42, 111, 219],
  green: [31, 157, 85],
  purple: [124, 58, 237],
  pink: [255, 79, 163],
  yellow: [255, 201, 40],
  black: [28, 28, 28],
  cream: [244, 233, 216],
};

/** The brightness of the most common tone in each kind's `base.skin.png` and `base.tee.png`: it becomes the color. */
const tones: Readonly<Record<Kind, { readonly skin: number; readonly tee: number }>> = {
  human: { skin: 145, tee: 125 },
  alien: { skin: 179, tee: 125 },
  robot: { skin: 87, tee: 125 },
};

/** How much each channel counts in a pixel's brightness. */
const brightness = [0.299, 0.587, 0.114];

/** An `feColorMatrix` that gives a pixel `color`, as bright as the pixel is against `tone`. */
const tint = (color: Rgb, tone: number) =>
  [
    ...color.map((channel) =>
      [...brightness.map((weight) => (channel / tone) * weight), 0, 0].join(" "),
    ),
    "0 0 0 1 0",
  ].join(" ");

const css = (color: Rgb) => `rgb(${color.join(" ")})`;

/** The colors a face can take, as CSS writes them. */
export const colorOf = {
  skin: (name: Skin) => css(skins[name]),
  tee: (name: Face["tee"]) => css(tees[name]),
  background: (name: Face["background"]) => css(backgrounds[name]),
};

/** The address of a layer's file, if there is one: the kind's own, else the human one. */
const urlOf = (kind: Kind, layer: string) =>
  files[`./face/${kind}/${layer}.png`] ?? files[`./face/${layer}.png`];

interface Layer {
  /** None for a part the face doesn't have. */
  readonly name: string | undefined;
  /** The tint it takes, when it isn't drawn as it is. */
  readonly tint?: "skin" | "tee";
}

/** What a face is drawn with: its background, the tints, and its images from bottom to top. */
export const drawingOf = ({ kind, head, eyes, face, clothes, skin, tee, background }: Face) => {
  // Hair and hats go under a beard or mustache, so its tips show over long hair. Eyewear's arms, its `.back` layer,
  // go under hair and hats, which hide them past the face.
  const layers: ReadonlyArray<Layer> = [
    { name: "base.tee", tint: "tee" },
    { name: "base.skin", tint: "skin" },
    { name: "base" },
    { name: clothes },
    { name: eyes && `${eyes}.back` },
    { name: head },
    // A robot's grin covers its speaker first, in the color of its skin.
    { name: face && `${face}.skin`, tint: "skin" },
    { name: face },
    { name: eyes },
  ];

  return {
    background: colorOf.background(background),
    tints: { skin: tint(skins[skin], tones[kind].skin), tee: tint(tees[tee], tones[kind].tee) },
    images: layers.flatMap(({ name, tint }) => {
      const href = name && urlOf(kind, name);

      return href ? [{ name, href, tint }] : [];
    }),
  };
};
