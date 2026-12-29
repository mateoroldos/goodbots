import { isUtf8 } from "node:buffer";
import { FileReader } from "@goodbots/core/file-reader";
import { FileContent, FileRefused } from "@goodbots/domain/file";
import { Effect, Layer, Match, Option, Predicate, Semaphore } from "effect";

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

/** What no text holds, and nearly every other file does. */
// oxlint-disable-next-line eslint/no-control-regex -- they are what it looks for.
const controls = /[\0-\u0008\u000E-\u001A\u001C-\u001F]/;

/**
 * How the text in `bytes` is written. One bad byte, such as where a file was cut, doesn't make UTF-8 something else:
 * it is while more of its letters read right than wrong. The rest is read as older Windows programs write it.
 */
const encodingOf = (bytes: Uint8Array): Bun.Encoding => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le";
  }

  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be";
  }

  if (isUtf8(bytes)) {
    return "utf8";
  }

  const text = new TextDecoder().decode(bytes);
  let [right, wrong] = [0, 0];

  for (let at = 0; at < text.length; at += 1) {
    const letter = text.charCodeAt(at);

    wrong += letter === 0xff_fd ? 1 : 0;
    right += letter > 0x7f && letter !== 0xff_fd ? 1 : 0;
  }

  return wrong <= right ? "utf8" : "windows-1252";
};

/** The text of `bytes`, unless they aren't text. */
const textOf = (bytes: Uint8Array) => {
  const encoding = encodingOf(bytes);
  // Any bytes read as UTF-16 nearly always hold half a pair somewhere, and few controls to tell them by.
  const fatal = encoding.startsWith("utf-16");

  return Option.liftThrowable(() => new TextDecoder(encoding, { fatal }).decode(bytes))().pipe(
    Option.filter((text) => !controls.test(text)),
  );
};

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
        (bytes) =>
          picture(bytes).pipe(
            Effect.map(({ content, shown }) => ({ content, pictures: [shown], text: "" })),
            // A text can start as some picture does, such as one whose first word is "BMW".
            Effect.catch((error) =>
              Option.match(textOf(bytes), {
                onNone: () => Effect.fail(error),
                onSome: (text) =>
                  Effect.succeed({
                    content: FileContent.cases.Text.make({ chars: text.length }),
                    pictures: [],
                    text,
                  }),
              }),
            ),
          ),
        (reading) => one.withPermit(reading),
      ),
    });
  }),
);

export * as BunFileReader from "./bun-file-reader.ts";
