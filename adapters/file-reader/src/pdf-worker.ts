import { BunRuntime, BunWorkerRunner } from "@effect/platform-bun";
import type { PDFiumDocument, PDFiumPage } from "@hyzyla/pdfium/inline";
import { PDFiumLibrary } from "@hyzyla/pdfium/inline";
import { Effect, Layer } from "effect";
import { RpcServer } from "effect/rpc";
import { PdfReading, Unreadable } from "./pdf-reading.ts";
import { side } from "./picture-side.ts";

/** A page with fewer letters than this is shown as a picture: a scan often holds a stamp or a page number as text. */
const fewLetters = 50;

/** A page an image covers with fewer letters than this is a scan with a line stamped on it, as signing services do. */
const stampLetters = 200;

/** The most pages of one PDF shown as pictures. */
const maxPictures = 20;

/** The text of a page, without what no text holds: PDFium marks a word broken over two lines with one of these. */
const textOf = (page: PDFiumPage) =>
  page
    .getText()
    .replaceAll("\r\n", "\n")
    // oxlint-disable-next-line eslint/no-control-regex -- they are what it takes out.
    .replaceAll(/[\0-\u0008\u000B-\u001F\uFFFE\uFFFF]/g, "")
    // Half of a pair alone, which providers refuse.
    .replaceAll(/\p{Surrogate}/gu, "")
    .trim();

/** What the library's PDFium has and the library doesn't. */
interface Pdfium {
  readonly HEAPU8: Uint8Array<ArrayBuffer>;
  readonly wasmExports: {
    readonly malloc: (bytes: number) => number;
    readonly free: (at: number) => void;
  };
  /** How many notes, stamps, form fields and links lie on a page. */
  readonly _FPDFPage_GetAnnotCount: (page: number) => number;
  /** Writes the four sides of a thing on its page, each a float, at the last four addresses. Answers 0 when it can't tell. */
  readonly _FPDFPageObj_GetBounds: (
    object: number,
    left: number,
    bottom: number,
    right: number,
    top: number,
  ) => number;
}

// SAFETY: the library types its own PDFium as `any`, and pins the version these functions are in.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above.
const pdfiumOf = (page: PDFiumPage) => page["module"] as Pdfium;

/** Whether anything is drawn on the page, or lies on it. */
const holdsAny = (page: PDFiumPage) =>
  page.getObjectCount() > 0 || pdfiumOf(page)._FPDFPage_GetAnnotCount(Number(page["pageIdx"])) > 0;

/** Whether images cover more than half of the page. Some scanners put theirs in a form. */
const isCovered = (page: PDFiumPage) => {
  const { originalWidth, originalHeight } = page.getOriginalSize();
  const pdfium = pdfiumOf(page);
  const at = pdfium.wasmExports.malloc(16);

  let covered = 0;

  for (const object of page.objects()) {
    if (
      (object.type === "image" || object.type === "form") &&
      pdfium._FPDFPageObj_GetBounds(object["objectIdx"], at, at + 4, at + 8, at + 12) !== 0
    ) {
      // Taken anew each time: PDFium's memory moves as it grows.
      const [left = 0, bottom = 0, right = 0, top = 0] = new Float32Array(
        pdfium.HEAPU8.buffer,
        at,
        4,
      );

      covered += (right - left) * (top - bottom);
    }
  }

  pdfium.wasmExports.free(at);

  return covered > (originalWidth * originalHeight) / 2;
};

/** `width` by `height` pixels, blue first and four bytes each, as a file `Bun.Image` opens. */
const bitmap = (width: number, height: number, pixels: Uint8Array) => {
  const headBytes = 54;
  const head = new DataView(new ArrayBuffer(headBytes));

  head.setUint16(0, 0x42_4d);
  head.setUint32(2, headBytes + pixels.length, true);
  head.setUint32(10, headBytes, true);
  head.setUint32(14, 40, true);
  head.setInt32(18, width, true);
  // Below zero, as the first row is the top one.
  head.setInt32(22, -height, true);
  head.setUint16(26, 1, true);
  head.setUint16(28, 32, true);
  head.setUint32(34, pixels.length, true);

  return Buffer.concat([new Uint8Array(head.buffer), pixels]);
};

const pictureOf = async (page: PDFiumPage) => {
  const { originalWidth, originalHeight } = page.getOriginalSize();

  const { width, height, data } = await page.render({
    render: "bitmap",
    colorSpace: "BGRA",
    renderFormFields: true,
    scale: side / Math.max(originalWidth, originalHeight),
  });

  const bytes = await new Bun.Image(bitmap(width, height, data)).jpeg({ quality: 80 }).bytes();

  return { width, height, bytes };
};

const read = async (document: PDFiumDocument) => {
  const texts: Array<string> = [];

  const pictures: Array<{ page: number; width: number; height: number; bytes: Uint8Array }> = [];

  let unread = 0;

  document.initializeFormFields();

  for (const page of document.pages()) {
    const number = page.number + 1;
    const text = textOf(page);

    if (text !== "") {
      texts.push(`[Page ${number}]\n${text}`);
    }

    // A blank page has nothing to show.
    if (
      (text.length < fewLetters && holdsAny(page)) ||
      (text.length < stampLetters && isCovered(page))
    ) {
      if (pictures.length < maxPictures) {
        pictures.push({ page: number, ...(await pictureOf(page)) });
      } else {
        unread += 1;
      }
    }

    page.close();
  }

  return { pages: document.getPageCount(), text: texts.join("\n\n"), pictures, unread };
};

/** What PDFium says of a PDF that opens with a password, or in a way it doesn't know. */
const locked = /password|security scheme/i;

/**
 * The worker that reads PDFs, away from the thread that serves requests. A crafted PDF can hold it inside PDFium: goodbots
 * stops waiting and reads the next one in a new worker, but this one can keep a core busy until goodbots restarts.
 */
const handlers = PdfReading.group.toLayer(
  Effect.gen(function* () {
    // Its code is in the library's own file, so the built server needs none beside it.
    const library = yield* Effect.promise(() => PDFiumLibrary.init({ disableBase64Warning: true }));

    return {
      Ready: () => Effect.void,
      Read: ({ bytes }) =>
        Effect.acquireUseRelease(
          Effect.tryPromise(() => library.loadDocument(bytes)),
          (document) => Effect.tryPromise(() => read(document)),
          (document) => Effect.sync(() => document.destroy()),
        ).pipe(
          Effect.mapError(
            ({ cause }) =>
              new Unreadable({
                why: cause instanceof Error && locked.test(cause.message) ? "locked" : "broken",
              }),
          ),
        ),
    };
  }),
);

RpcServer.layer(PdfReading.group).pipe(
  Layer.provide(handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide(BunWorkerRunner.layer),
  Layer.launch,
  BunRuntime.runMain,
);
