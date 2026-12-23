import { BunRuntime, BunWorkerRunner } from "@effect/platform-bun";
import { Defuddle } from "defuddle/node";
import { Effect, Layer, Option } from "effect";
import { RpcServer } from "effect/rpc";
import { parseHTML } from "linkedom";
import { Conversion, TooDeep } from "./conversion.ts";

/**
 * The deepest nesting converted: the converter's time grows with the square of the depth, about a second at 500. The
 * deepest of the real pages measured was 40.
 */
const deepest = 500;

/** The fetch the converter is given: one that never leaves the machine. */
const noFetch: typeof fetch = Object.assign(
  () => Promise.reject(new Error("The converter may not fetch")),
  { preconnect: () => undefined },
);

/** As much of a DOM element as measuring depth needs. */
interface Nested {
  readonly children: Iterable<Nested>;
}

/** Whether anything under `root` sits more than `deepest` elements down. */
const tooDeep = (root: Nested) => {
  const open: Array<readonly [Nested, number]> = [[root, 1]];

  for (let entry = open.pop(); entry !== undefined; entry = open.pop()) {
    const [element, depth] = entry;

    if (depth > deepest) {
      return true;
    }

    for (const child of element.children) {
      open.push([child, depth + 1]);
    }
  }

  return false;
};

const nothing = { content: "", title: "" };

/** A page parsed: its root element, and the conversion still to run. */
interface Parsed {
  readonly root: Nested;
  readonly convert: () => ReturnType<typeof Defuddle>;
}

/**
 * `html` inside the `<html>`, `<head>` and `<body>` a page may leave out: what its head held, and its title, in the
 * head, and the rest in the body, without the tags of the three it did write.
 */
const whole = (html: string) => {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html);
  const headless = head === null ? html : html.replace(head[0], "");
  const title = /<title\b[^>]*>[\s\S]*?<\/title\s*>/i.exec(headless)?.[0] ?? "";

  const rest = headless
    .replace(title, "")
    .replaceAll(/<!doctype\b[^>]*>|<\/?(?:html|body)\b[^>]*>/gi, "");

  return `<!DOCTYPE html><html><head>${head?.[1] ?? ""}${title}</head><body>${rest}</body></html>`;
};

const parsed = (html: string, url: string): Parsed => {
  /* oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-member-access, typescript/no-unsafe-call -- linkedom's types don't resolve for the linter; it gives a DOM Document. */
  const asWritten = parseHTML(html).document;

  // HTML lets a page leave out <html> and <body>. The parser doesn't add them: it takes the first element for the
  // root and finds no body, so a page with nothing in its body is read again with the three in place.
  const complete =
    asWritten.documentElement?.tagName === "HTML" &&
    ((asWritten.body?.children.length ?? 0) > 0 ||
      (asWritten.body?.textContent ?? "").trim() !== "");

  const document = complete ? asWritten : parseHTML(whole(html)).document;

  return {
    root: document.documentElement,
    convert: () => Defuddle(document, url, { markdown: true, useAsync: false, fetch: noFetch }),
  };
  /* oxlint-enable typescript/no-unsafe-assignment, typescript/no-unsafe-member-access, typescript/no-unsafe-call */
};

/**
 * The worker that turns HTML into markdown, away from the thread that serves requests: a crafted page can hold the
 * converter for a long time, and nothing but ending its thread stops it.
 *
 * The converter never asks a third party about a page, which it would for some sites if left to.
 */
const handlers = Conversion.group.toLayer({
  Ready: () => Effect.void,
  Convert: ({ html, url }) =>
    Effect.gen(function* () {
      const page = parsed(html, url);

      if (tooDeep(page.root)) {
        return yield* new TooDeep();
      }

      const converted = yield* Effect.option(Effect.tryPromise(page.convert));

      return Option.match(converted, {
        onNone: () => nothing,
        onSome: ({ content, title }) => ({ content, title }),
      });
    }).pipe(Effect.catchDefect(() => Effect.succeed(nothing))),
});

RpcServer.layer(Conversion.group).pipe(
  Layer.provide(handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide(BunWorkerRunner.layer),
  Layer.launch,
  BunRuntime.runMain,
);
