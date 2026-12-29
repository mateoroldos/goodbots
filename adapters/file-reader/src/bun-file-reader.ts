import { isUtf8 } from "node:buffer";
import { FileReader } from "@goodbots/core/file-reader";
import { FileContent, FileRefused } from "@goodbots/domain/file";
import { LimitedWorker } from "@goodbots/worker/limited-worker";
import { Array, Effect, Layer, Match, Option, Predicate, Semaphore } from "effect";
import type { Duration } from "effect";
import { RpcClient } from "effect/rpc";
import { PdfReading } from "./pdf-reading.ts";
import { side } from "./picture-side.ts";

/**
 * The file of the worker that reads PDFs: its source beside this file, or `pdf-worker.js` beside the built code, where
 * the server's build puts it (`apps/web/vite.config.ts`).
 */
const workerFile = new URL(
  import.meta.url.endsWith(".ts") ? "./pdf-worker.ts" : "./pdf-worker.js",
  import.meta.url,
);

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

const startsWith = (bytes: Uint8Array, letters: string, at = 0) =>
  new TextDecoder("latin1").decode(bytes.subarray(at, at + letters.length)) === letters;

/** What each track of an MP4 is for, as its handler says: `soun`, or `vide` for a moving picture. */
const tracksOf = (bytes: Uint8Array) => {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tracks = new Set<string>();

  for (let at = file.indexOf("hdlr"); at !== -1; at = file.indexOf("hdlr", at + 4)) {
    tracks.add(file.toString("latin1", at + 12, at + 16));
  }

  return tracks;
};

/** The kind of recording `bytes` are, unless they aren't one. One with a moving picture is a video. */
const formatOf = (bytes: Uint8Array): FileReader.Recording["format"] | undefined => {
  const [first, second = 0, third = 0] = bytes;

  if (startsWith(bytes, "OggS")) {
    return startsWith(bytes, "theora", 29) ? undefined : "ogg";
  }

  if (startsWith(bytes, "RIFF") && startsWith(bytes, "WAVE", 8)) {
    return "wav";
  }

  if (startsWith(bytes, "fLaC")) {
    return "flac";
  }

  if (startsWith(bytes, "ftyp", 4)) {
    const tracks = tracksOf(bytes);

    return tracks.has("soun") && !tracks.has("vide") ? "m4a" : undefined;
  }

  if (startsWith(bytes, "\u001AE\u00DF\u00A3")) {
    // Its tracks come before its sound, each with the name of its codec: `V_VP9`, or `A_OPUS`.
    return Buffer.from(bytes.subarray(0, 4096)).includes("V_") ? undefined : "webm";
  }

  // An MP3 starts with its title, or with a frame: eleven ones, then a version, the third layer and a bit rate.
  const isFrame =
    first === 0xff && (second & 0xe6) === 0xe2 && (second & 0x18) !== 0x08 && third >> 4 !== 0x0f;

  return startsWith(bytes, "ID3") || isFrame ? "mp3" : undefined;
};

/** Whether the bytes start as a PDF does. */
const isPdf = (bytes: Uint8Array) =>
  new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().startsWith("%PDF-");

export const layerWith = ({
  limit = "1 minute",
  megabytes = 1024,
}: {
  /** How long one PDF may take to read. */
  readonly limit?: Duration.Input;
  /** How much memory one PDF may take to read. */
  readonly megabytes?: number;
}) =>
  Layer.effect(
    FileReader.Service,
    Effect.gen(function* () {
      // A large picture takes hundreds of megabytes while it is open, so one is at a time.
      const one = yield* Semaphore.make(1);

      const pdfs = yield* LimitedWorker.make({
        spawn: () => new Worker(workerFile),
        client: RpcClient.make(PdfReading.group),
        does: "reads PDFs",
        limit,
        megabytes,
      });

      const pdf = (bytes: Uint8Array) =>
        pdfs((client) => client.Read({ bytes })).pipe(
          Effect.map(({ pages, text, pictures, unread }) => ({
            content: FileContent.cases.Pdf.make({
              pages,
              chars: text.length,
              pictures: Array.map(pictures, ({ page, width, height }) => ({ page, width, height })),
              unread,
            }),
            pictures: Array.map(pictures, ({ bytes: shown }) => shown),
            text,
          })),
          Effect.mapError(
            (error) =>
              new FileRefused({
                why: Predicate.isString(error)
                  ? error === "broken"
                    ? "broken"
                    : "heavy"
                  : error.why,
              }),
          ),
        );

      const other = (bytes: Uint8Array) =>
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
          (reading) => one.withPermit(reading),
        );

      return FileReader.Service.of({
        recording: (bytes) =>
          Option.map(Option.fromUndefinedOr(formatOf(bytes)), (format) => ({ bytes, format })),
        read: Effect.fn("BunFileReader.read")(
          (bytes): Effect.Effect<FileReader.Read, FileRefused> =>
            isPdf(bytes) ? pdf(bytes) : other(bytes),
        ),
      });
    }),
  );

export const layer = layerWith({});

export * as BunFileReader from "./bun-file-reader.ts";
