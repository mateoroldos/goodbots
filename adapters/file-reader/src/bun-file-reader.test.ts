import { assert, it } from "@effect/vitest";
import { FileReader } from "@goodbots/core/file-reader";
import { FileContent } from "@goodbots/domain/file";
import { Array, Effect, Option } from "effect";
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

/** What a page of a PDF draws: some words, or a black square. */
const written = (words: string) => `BT /F 12 Tf 50 700 Td (${words}) Tj ET`;

const square = "100 100 300 300 re f";

/** An image of one dot, drawn this large. */
const image = (width: number, height: number) =>
  `q ${width} 0 0 ${height} 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 ID A EI Q`;

/** A PDF of these pages, each half as wide as it is high. It has no index, which readers do without. */
const pdf = (pages: ReadonlyArray<string>, more = "") => {
  const kids = Array.map(pages, (_, at) => `${10 + 2 * at} 0 R`).join(" ");

  const drawn = Array.flatMap(pages, (page, at) => [
    `${10 + 2 * at} 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 400 800]/Contents ${11 + 2 * at} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</Scan 4 0 R>>>>>> endobj`,
    `${11 + 2 * at} 0 obj <</Length ${page.length}>> stream\n${page}\nendstream endobj`,
  ]);

  return new TextEncoder().encode(
    Array.join(
      [
        "%PDF-1.4",
        "1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj",
        `2 0 obj <</Type/Pages/Count ${pages.length}/Kids[${kids}]>> endobj`,
        "3 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica>> endobj",
        "4 0 obj <</Type/XObject/Subtype/Form/BBox[0 0 400 800]/Length 16>> stream\n0 0 400 800 re f\nendstream endobj",
        ...drawn,
        `trailer <</Root 1 0 R${more}>>`,
        "%%EOF",
      ],
      "\n",
    ),
  );
};

const lease = "The rent is six hundred euros a month, due on the first.";

/** For a test that starts PDFium or draws many pages: a second alone, and several times that while every package's tests run. */
const slow = { timeout: 30_000 };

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

  it.effect(
    "reads the text of a PDF by page, and shows its first pages with next to none",
    () =>
      Effect.gen(function* () {
        const scans = Array.makeBy(20, () => square);

        const { content, pictures, text } = yield* read(
          pdf([written(lease), "", written("p. 3"), ...scans]),
        );

        const first = yield* Effect.promise(() =>
          new Bun.Image(pictures[0] ?? new Uint8Array()).metadata(),
        );

        assert.strictEqual(text, `[Page 1]\n${lease}\n\n[Page 3]\np. 3`);

        assert.deepStrictEqual(
          [first.format, first.width, first.height, pictures.length],
          ["jpeg", 784, 1568, 20],
        );
        assert.deepStrictEqual(
          content,
          FileContent.cases.Pdf.make({
            pages: 23,
            chars: text.length,
            pictures: Array.map(Array.range(3, 22), (page) => ({ page, width: 784, height: 1568 })),
            unread: 1,
          }),
        );
      }),
    slow,
  );

  it.effect.each([
    ["an image covers it, as in a scan with a stamp", image(400, 800), 1],
    ["a form covers it, as some scanners draw one", "/Scan Do", 1],
    ["it holds a logo", image(100, 100), 0],
  ] as const)(
    "a page of few words is a picture when most of it is one: %s",
    ([, drawn, most]) =>
      Effect.gen(function* () {
        const { pictures } = yield* read(pdf([`${drawn} ${written(lease)}`]));

        assert.lengthOf(pictures, most);
      }),
    slow,
  );

  it.effect("shows a page that holds only what lies on it, such as a stamp", () =>
    Effect.gen(function* () {
      const empty = new TextDecoder().decode(pdf([""]));

      const stamped = empty.replace(
        "/MediaBox",
        "/Annots[<</Type/Annot/Subtype/Square/Rect[100 100 300 300]/IC[0 0 0]>>]/MediaBox",
      );

      const { pictures } = yield* read(new TextEncoder().encode(stamped));

      assert.lengthOf(pictures, 1);
    }),
  );

  it.effect.each([
    ["a PDF cut short", new TextEncoder().encode("%PDF-1.4\n1 0 obj"), "broken"],
    [
      "a PDF with a password",
      pdf(
        [written(lease)],
        `/ID[<00><00>]/Encrypt<</Filter/Standard/V 1/R 2/P -4/O<${"00".repeat(32)}>/U<${"00".repeat(32)}>>>`,
      ),
      "locked",
    ],
    ["a photo cut short", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), "broken"],
    ["a picture with too many pixels", huge, "big"],
    ["a zip", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0]), "unknown"],
  ] as const)("refuses %s", ([, bytes, why]) =>
    Effect.gen(function* () {
      assert.strictEqual(yield* whyNot(bytes), why);
    }),
  );
});

/** The start of a file, one letter a byte. */
const letters = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

const track = (handler: string) => `hdlr\0\0\0\0\0\0\0\0${handler}`;

it.effect.each([
  ["Telegram's voice notes", "OggS", "ogg"],
  ["an MP3 with a title", "ID3\u0004", "mp3"],
  ["an MP3 without one", "\u00FF\u00FB\u0090", "mp3"],
  ["a wave", "RIFF\0\0\0\0WAVE", "wav"],
  ["an iPhone's memo", `\0\0\0\u001CftypM4A ${track("soun")}`, "m4a"],
  ["a video", `\0\0\0\u001Cftypisom${track("vide")}${track("soun")}`, undefined],
  ["a HEIC photo", `\0\0\0\u001Cftypheic${track("pict")}`, undefined],
  ["a JPEG", "\u00FF\u00D8\u00FF\u00E0", undefined],
  ["Windows' UTF-16", "\u00FF\u00FEA\0", undefined],
] as const)("tells a recording by its bytes: %s", ([, text, format]) =>
  Effect.gen(function* () {
    const reader = yield* FileReader.Service;
    const found = reader.recording(letters(text));

    assert.strictEqual(Option.getOrUndefined(found)?.format, format);
  }).pipe(Effect.provide(BunFileReader.layer)),
);

it.effect(
  "gives up on a PDF that takes too long",
  () =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(read(pdf([written(lease)])));

      assert.strictEqual(refused.why, "heavy");
    }).pipe(Effect.provide(BunFileReader.layerWith({ limit: 0 }))),
  slow,
);
