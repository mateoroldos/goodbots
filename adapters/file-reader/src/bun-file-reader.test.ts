import { assert, it } from "@effect/vitest";
import { FileReader } from "@goodbots/core/file-reader";
import { FileContent } from "@goodbots/domain/file";
import { Array, Effect } from "effect";
import { BunFileReader } from "./bun-file-reader.ts";

/** A white bitmap, which holds no more than its size and its pixels. */
const bitmap = (width: number, height: number) => {
  const bytes = new Uint8Array(54 + width * height * 4).fill(255);
  const view = new DataView(bytes.buffer);

  bytes.fill(0, 0, 54);
  bytes.set([0x42, 0x4d]);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);

  return bytes;
};

/** `jpeg` with a note beside it, as a camera writes one: hold it a quarter turn to the right, and `where` it was. */
const fromCamera = (jpeg: Uint8Array, where: string) => {
  const said = new TextEncoder().encode(where);
  const tag = [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0];
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, ...tag];
  const note = [...exif, 0, 0, 0, 0, ...said];
  const length = note.length + 2;

  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    length >> 8,
    length & 255,
    ...note,
    ...jpeg.slice(2),
  ]);
};

/** `jpeg` with its drawing in it `times` times. */
const redrawn = (jpeg: Uint8Array, times: number) => {
  const start = jpeg.findIndex((byte, at) => byte === 0xff && jpeg[at + 1] === 0xda);
  const drawing = jpeg.slice(start, -2);

  return new Uint8Array([
    ...jpeg.slice(0, start),
    ...Array.makeBy(times, () => [...drawing]).flat(),
    0xff,
    0xd9,
  ]);
};

/** A small file that says it holds 13 million by 13 million pixels. */
const huge = bitmap(100, 100);

huge.set([200, 0, 0, 0, 200], 20);

const read = (bytes: Uint8Array) => FileReader.Service.use((reader) => reader.read(bytes));

const whyNot = (bytes: Uint8Array) => Effect.map(Effect.flip(read(bytes)), ({ why }) => why);

it.layer(BunFileReader.layer)((it) => {
  it.effect("shows a model a photo upright, small, and without where it was taken", () =>
    Effect.gen(function* () {
      const jpeg = yield* Effect.promise(() => new Bun.Image(bitmap(2000, 1000)).jpeg().bytes());
      const { content, pictures } = yield* read(fromCamera(jpeg, "at home"));

      assert.deepStrictEqual(
        content,
        FileContent.cases.Picture.make({ mediaType: "image/jpeg", width: 784, height: 1568 }),
      );
      assert.isFalse(new TextDecoder("latin1").decode(pictures[0]).includes("at home"));
    }),
  );

  it.effect("keeps what is transparent in a picture that isn't a photo", () =>
    Effect.gen(function* () {
      const png = yield* Effect.promise(() => new Bun.Image(bitmap(20, 10)).png().bytes());
      const { content } = yield* read(png);

      assert.deepStrictEqual(
        content,
        FileContent.cases.Picture.make({ mediaType: "image/webp", width: 20, height: 10 }),
      );
    }),
  );

  it.effect("refuses a photo drawn over and over, and takes one with a film behind it", () =>
    Effect.gen(function* () {
      const jpeg = yield* Effect.promise(() => new Bun.Image(bitmap(20, 10)).jpeg().bytes());
      const film = Array.makeBy(60, () => [0xff, 0xda, 0, 2]).flat();

      assert.strictEqual(yield* whyNot(redrawn(jpeg, 60)), "heavy");
      assert.lengthOf((yield* read(new Uint8Array([...jpeg, ...film]))).pictures, 1);
    }),
  );

  it.effect.each([
    ["the usual encoding", new TextEncoder().encode("\uFEFFAño,Tomi\n"), "Año,Tomi\n"],
    [
      "it with a byte that broke",
      Uint8Array.of(...new TextEncoder().encode("Año, Tomás"), 0xc3),
      "Año, Tomás\uFFFD",
    ],
    ["older Windows programs'", Uint8Array.of(0x41, 0xf1, 0x6f, 0x0d, 0x0a), "Año\r\n"],
    ["Windows' UTF-16", Uint8Array.of(0xff, 0xfe, 0x41, 0, 0xf1, 0), "Añ"],
    ["what starts like a bitmap", new TextEncoder().encode("BMW, 2019"), "BMW, 2019"],
  ] as const)("reads text in %s", ([, bytes, text]) =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* read(bytes), {
        content: FileContent.cases.Text.make({ chars: text.length }),
        pictures: [],
        text,
      });
    }),
  );

  it.effect.each([
    ["a photo cut short", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), "broken"],
    ["a picture with too many pixels", huge, "big"],
    ["a zip", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0]), "unknown"],
  ] as const)("refuses %s", ([, bytes, why]) =>
    Effect.gen(function* () {
      assert.strictEqual(yield* whyNot(bytes), why);
    }),
  );
});
