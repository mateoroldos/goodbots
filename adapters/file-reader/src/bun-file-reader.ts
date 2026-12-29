import { FileReader } from "@goodbots/core/file-reader";
import { FileContent, FileRefused } from "@goodbots/domain/file";
import { Effect, Layer, Match, Predicate, Semaphore } from "effect";

/** The longest side of a picture a model is shown: about 2,400 tokens at most, and small print still reads. */
const side = 1568;

/** The most pixels a picture may have: opened, each takes four bytes, however small the file. */
const maxPixels = 100_000_000;

/** The most scans a JPEG may have: each is drawn over the whole picture, and a real one has about ten. */
const maxScans = 50;

/** The markers of a JPEG that start a scan and end the picture. */
const [scan, end] = [0xda, 0xd9];

/** Whether the marker is followed by its length; the others stand alone, or are drawn bytes written to look like one. */
const hasLength = (marker: number) =>
  marker > 0x01 && marker < 0xff && !(marker >= 0xd0 && marker <= end);

/** The scans of a JPEG, up to its end: what follows it, such as a motion photo's film, isn't drawn. 0 for another kind. */
const scansOf = (bytes: Uint8Array) => {
  let scans = 0;
  let at = bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes.indexOf(0xff, 2) : -1;

  while (at !== -1) {
    const marker = bytes[at + 1] ?? end;

    if (marker === end) {
      return scans;
    }

    scans += marker === scan ? 1 : 0;

    // One that says how long it is can hold any bytes, such as a small picture of its own.
    const length = hasLength(marker) ? (bytes[at + 2] ?? 0) * 256 + (bytes[at + 3] ?? 0) : 0;

    // A run of FF is one marker with room before it.
    at = bytes.indexOf(0xff, at + (marker === 0xff ? 1 : 2 + length));
  }

  return scans;
};

/** Why Bun opened no picture, by the code of its error. */
const whyNot = Match.type<string>().pipe(
  Match.when("ERR_IMAGE_TOO_MANY_PIXELS", () => "big" as const),
  Match.when("ERR_IMAGE_FORMAT_UNSUPPORTED", () => "format" as const),
  Match.when("ERR_IMAGE_UNKNOWN_FORMAT", () => "unknown" as const),
  Match.orElse(() => "broken" as const),
);

/** The picture upright, small enough for a model, and without what the camera wrote beside it, such as where it was. */
const picture = Effect.fnUntraced(function* (bytes: Uint8Array) {
  if (scansOf(bytes) > maxScans) {
    return yield* new FileRefused({ why: "heavy" });
  }

  return yield* Effect.tryPromise({
    try: async () => {
      const { format } = await new Bun.Image(bytes, { maxPixels }).metadata();

      const small = new Bun.Image(bytes, { maxPixels }).resize(side, side, {
        fit: "inside",
        withoutEnlargement: true,
      });

      // A JPEG would turn what is transparent black. A photo stays JPEG, which every model server opens.
      const [mediaType, shown] =
        format === "jpeg"
          ? (["image/jpeg", await small.jpeg({ quality: 80 }).bytes()] as const)
          : (["image/webp", await small.webp({ quality: 80 }).bytes()] as const);

      const { width, height } = await new Bun.Image(shown).metadata();

      return { content: FileContent.cases.Picture.make({ mediaType, width, height }), shown };
    },
    catch: (error) =>
      new FileRefused({
        why: whyNot(Predicate.hasProperty(error, "code") ? String(error.code) : ""),
      }),
  });
});

export const layer = Layer.effect(
  FileReader.Service,
  Effect.gen(function* () {
    // A large picture takes hundreds of megabytes while it is open, so one is at a time.
    const one = yield* Semaphore.make(1);

    return FileReader.Service.of({
      read: Effect.fn("BunFileReader.read")(
        function* (bytes) {
          const { content, shown } = yield* picture(bytes);

          return { content, pictures: [shown] };
        },
        (reading) => one.withPermit(reading),
      ),
    });
  }),
);

export * as BunFileReader from "./bun-file-reader.ts";
