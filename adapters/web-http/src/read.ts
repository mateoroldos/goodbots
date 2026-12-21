import { FetchFailed, Page } from "@goodbots/domain/web";
import { Effect, Match, Option, Schema } from "effect";
import type { Converter } from "./converter.ts";
import type { Guarded } from "./guarded.ts";

/** The most characters of HTML handed to the converter, which holds the server's one thread while it works. */
const htmlChars = 1_000_000;

/** The most characters of a page's title kept. */
const titleChars = 200;

/** A media type a site may put into a sentence the model reads. */
const plainType = /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,60}$/;

const decoded = (bytes: Uint8Array, label: string) => {
  try {
    // SAFETY: a label no decoder knows throws, which the catch below answers.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the site names the charset; the decoder is its check.
    return new TextDecoder(label as Bun.Encoding, { fatal: false }).decode(bytes);
  } catch {
    // A label no decoder knows.
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
};

/**
 * The charset `bytes` are in: the one the site states, else a byte-order mark's, else for HTML the one a `<meta>` in
 * its first 1,024 bytes states, else UTF-8.
 */
const charsetOf = (bytes: Uint8Array, stated: string, html: boolean) => {
  const header = /charset\s*=\s*"?([\w-]+)/i.exec(stated)?.[1];

  if (header !== undefined) {
    return header;
  }

  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le";
  }

  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be";
  }

  const start = decoded(bytes.subarray(0, 1024), "latin1");

  return (html ? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1] : undefined) ?? "utf8";
};

/** What kind of thing a media type is, when goodbots can't read it as text. */
const kindOf = (mediaType: string) => {
  if (mediaType.startsWith("image/")) {
    return "an image";
  }

  if (mediaType.startsWith("audio/") || mediaType.startsWith("video/")) {
    return "sound or video";
  }

  return mediaType === "application/pdf" ? "a PDF" : "a file";
};

/** How goodbots reads a media type: as HTML, as the text it is (JSON and XML too), or not at all. */
const readingOf = (mediaType: string, bytes: Uint8Array) => {
  if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
    return "html";
  }

  if (
    mediaType.startsWith("text/") ||
    /^application\/(json|xml)$/.test(mediaType) ||
    /\+(json|xml)$/.test(mediaType)
  ) {
    return "text";
  }

  if (mediaType !== "" && mediaType !== "application/octet-stream") {
    return "none";
  }

  // A site that names no type: a zero byte means a file, a leading `<` a page, anything else text.
  const start = bytes.subarray(0, 1024);

  if (start.includes(0)) {
    return "none";
  }

  return decoded(start, "latin1").trimStart().startsWith("<") ? "html" : "text";
};

const pageOf = Schema.decodeUnknownOption(Page);

const failed = (asked: string, reason: FetchFailed["reason"], detail: string) =>
  new FetchFailed({ url: asked, reason, detail });

/**
 * `fetched` as a page of text: markdown of the main content for HTML, with absolute links and without what a reader
 * wouldn't see; other text, JSON too, as it is. Images, sound, PDFs and files are a `type` failure, and
 * a page that leaves no text an `empty` one. `asked` is the address the fetch began at.
 *
 * `convert` turns HTML into markdown. A page it gives up on is a failure too: `timeout` when it took too long, `type`
 * when it nests too deep.
 */
export const page = (
  fetched: Guarded.Fetched,
  asked: string,
  convert: Converter.Convert,
): Effect.Effect<Page, FetchFailed> =>
  Effect.gen(function* () {
    const stated = Option.getOrElse(fetched.type, () => "");
    const mediaType = (stated.split(";")[0] ?? "").trim().toLowerCase();
    const named = mediaType !== "" && mediaType !== "application/octet-stream";
    const reading = readingOf(mediaType, fetched.body);

    if (reading === "none") {
      return yield* failed(
        asked,
        "type",
        `This is ${kindOf(mediaType)}${plainType.test(mediaType) ? ` (${mediaType})` : ""}, which WebFetch can't read.`,
      );
    }

    const raw = decoded(fetched.body, charsetOf(fetched.body, stated, reading === "html"));

    const read = yield* Effect.gen(function* () {
      if (reading === "text") {
        return { text: raw, title: undefined, cut: false };
      }

      const { content, title } = yield* Effect.catch(
        convert(raw.slice(0, htmlChars), fetched.url),
        (failure) =>
          Effect.fail(
            Match.value(failure).pipe(
              Match.when("slow", () =>
                failed(asked, "timeout", "The page took too long to turn into text."),
              ),
              Match.when("heavy", () =>
                failed(asked, "type", "The page takes too much memory for WebFetch to read."),
              ),
              Match.when("deep", () =>
                failed(asked, "type", "The page is nested too deep for WebFetch to read."),
              ),
              // goodbots' fault, not the page's: the log says why.
              Match.when("broken", () =>
                failed(asked, "empty", "goodbots couldn't turn the page into text. Tell the user."),
              ),
              Match.exhaustive,
            ),
          ),
      );

      return {
        text: content,
        // One line of plain characters: the site chose it.
        title:
          title
            .replaceAll(/[\p{Cc}\p{Cf}]/gu, " ")
            .replaceAll(/\s+/g, " ")
            .trim()
            .slice(0, titleChars) || undefined,
        cut: raw.length > htmlChars,
      };
    });

    if (read.text.trim() === "") {
      return yield* failed(
        asked,
        "empty",
        Match.value(reading).pipe(
          Match.when("text", () => "The page is empty."),
          Match.when("html", () =>
            /<frameset\b/i.test(raw)
              ? "The page is a set of frames, which WebFetch can't read. Try the address of one of its frames."
              : // A page built by JavaScript, a login wall and a bot check all look like this.
                "The page gave no text to read: it may need JavaScript or a login. Try a search result that quotes it.",
          ),
          Match.exhaustive,
        ),
      );
    }

    const untitled = {
      url: fetched.url,
      // A page that named no type is called what it was read as.
      mediaType:
        named && plainType.test(mediaType)
          ? mediaType
          : reading === "html"
            ? "text/html"
            : "text/plain",
      text: read.text,
      bodyCut: fetched.bodyCut || read.cut,
    };

    const made = pageOf(read.title === undefined ? untitled : { ...untitled, title: read.title });

    return yield* Option.match(made, {
      // Only its address can fail: a redirect to one longer than goodbots takes.
      onNone: () =>
        Effect.fail(
          failed(asked, "blocked", "The page's address is too long for goodbots to keep."),
        ),
      onSome: Effect.succeed,
    });
  });

export * as Read from "./read.ts";
