import { BunRuntime, BunWorkerRunner } from "@effect/platform-bun";
import { Defuddle } from "defuddle/node";
import { Effect, Layer, Option } from "effect";
import { RpcServer } from "effect/rpc";
import { parseHTML } from "linkedom";
import { Conversion, TooDeep } from "./conversion.ts";

/** The deepest nesting converted: past it the converter's time grows with the square of the depth. */
const deepest = 3000;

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

const parsed = (html: string, url: string): Parsed => {
  /* oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-member-access -- linkedom's types don't resolve for the linter; it gives a DOM Document. */
  const document = parseHTML(html).document;

  return {
    root: document.documentElement,
    convert: () => Defuddle(document, url, { markdown: true, useAsync: false, fetch: noFetch }),
  };
  /* oxlint-enable typescript/no-unsafe-assignment, typescript/no-unsafe-member-access  */
};

/**
 * The worker that turns HTML into markdown, away from the thread that serves requests: a crafted page can hold the
 * converter for a long time, and nothing but ending its thread stops it.
 *
 * The converter never asks a third party about a page, which it would for some sites if left to.
 */
const handlers = Conversion.group.toLayer({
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
