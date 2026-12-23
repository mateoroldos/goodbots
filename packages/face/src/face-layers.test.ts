import type { Face } from "@goodbots/domain/face";
import { clothes, eyes, faces, heads, kinds, skins } from "@goodbots/domain/face-parts";
import { assert, it } from "vitest";
import { drawingOf } from "./face-layers.ts";

const bare = (kind: Face["kind"]): Face => ({
  kind,
  skin: skins[kind][0],
  tee: "grey",
  background: "orange",
});

/** The files a face is drawn with, from bottom to top, by their path in the art's folder. */
const filesOf = (face: Face) =>
  drawingOf(face).images.map(({ href }) => href.replace(/^.*\/face\//, "").replace(/\?.*$/, ""));

it("draws eyewear's arms under the hair, and a mustache over it, each from the kind's own art when it has it", () => {
  const face: Face = {
    ...bare("alien"),
    head: "longhair",
    eyes: "sunglasses",
    face: "handlebar",
    clothes: "suit",
  };

  assert.deepStrictEqual(filesOf(face), [
    "alien/base.tee.png",
    "alien/base.skin.png",
    "alien/base.png",
    "suit.png",
    "alien/sunglasses.back.png",
    "alien/longhair.png",
    "alien/handlebar.png",
    "alien/sunglasses.png",
  ]);
});

it("covers a robot's speaker, in its skin's color, under a grin", () => {
  const { images } = drawingOf({ ...bare("robot"), face: "grin" });

  assert.deepStrictEqual(
    images.slice(-2).map(({ name, tint }) => ({ name, tint })),
    [
      { name: "grin.skin", tint: "skin" },
      { name: "grin", tint: undefined },
    ],
  );
});

it.each(kinds)("has art for each part an agent's file can name, on the kind %s", (kind) => {
  const plain = filesOf(bare(kind)).length;

  const dressed: ReadonlyArray<Face> = [
    ...heads.map((head) => ({ ...bare(kind), head })),
    ...eyes.map((eyes) => ({ ...bare(kind), eyes })),
    ...faces.map((face) => ({ ...bare(kind), face })),
    ...clothes.map((clothes) => ({ ...bare(kind), clothes })),
  ];

  assert.deepStrictEqual(
    dressed.filter((face) => filesOf(face).length <= plain),
    [],
  );
});
