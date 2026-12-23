import type { Face } from "@goodbots/domain/face";
import {
  backgrounds,
  clothes,
  eyes,
  faces,
  heads,
  kinds,
  skins,
  tees,
} from "@goodbots/domain/face-parts";
import { Struct } from "effect";

/** The parts chosen by how they look, in the order the picker shows them. */
export const parts = ["kind", "head", "eyes", "face", "clothes"] as const;

export type Part = (typeof parts)[number];

/** The face with each choice there is for a part, going without it first. A kind comes in its own first skin. */
export const choicesOf: Readonly<Record<Part, (face: Face) => ReadonlyArray<Face>>> = {
  kind: (face) =>
    kinds.map((kind) => (kind === face.kind ? face : { ...face, kind, skin: skins[kind][0] })),
  head: (face) => {
    const bare = Struct.omit(face, ["head"]);

    return [bare, ...heads.map((head) => ({ ...bare, head }))];
  },
  eyes: (face) => {
    const bare = Struct.omit(face, ["eyes"]);

    return [bare, ...eyes.map((eyes) => ({ ...bare, eyes }))];
  },
  face: (face) => {
    const bare = Struct.omit(face, ["face"]);

    return [bare, ...faces.map((each) => ({ ...bare, face: each }))];
  },
  clothes: (face) => {
    const bare = Struct.omit(face, ["clothes"]);

    return [bare, ...clothes.map((clothes) => ({ ...bare, clothes }))];
  },
};

/** The part names that aren't words of their own. */
const names = {
  longhair: "long hair",
  cowboy: "cowboy hat",
  propeller: "propeller cap",
  roundglasses: "round glasses",
  glasses3d: "3D glasses",
  handlebar: "handlebar mustache",
  hawaiian: "hawaiian shirt",
} as const;

const hasOwnWord = (name: string): name is keyof typeof names => name in names;

/** What a face has as `part`, in words. */
export const wordFor = (face: Face, part: Part) => {
  const name = face[part];

  if (name === undefined) {
    return part === "clothes" ? "tee" : "none";
  }

  return hasOwnWord(name) ? names[name] : name;
};

/** A face in words, for whoever doesn't see it: "alien, long hair, suit". */
export const inWords = (face: Face) =>
  parts
    .flatMap((part) => {
      const word = wordFor(face, part);

      return word === "none" ? [] : [word];
    })
    .join(", ");

const pick = <Item>(items: readonly [Item, ...ReadonlyArray<Item>]) =>
  items[Math.floor(Math.random() * items.length)] ?? items[0];

/** A face with every part left to chance. */
export const shuffled = () => {
  const kind = pick(kinds);

  const start: Face = {
    kind,
    skin: pick<Face["skin"]>(skins[kind]),
    tee: pick(tees),
    background: pick(backgrounds),
  };

  return (["head", "eyes", "face", "clothes"] as const).reduce(
    (face, part) => pick([face, ...choicesOf[part](face).slice(1)]),
    start,
  );
};
