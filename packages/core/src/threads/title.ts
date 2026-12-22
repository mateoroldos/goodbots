import { Array, Effect, Option, Stream } from "effect";
import { Prompt } from "effect/ai";
import type { Response } from "effect/ai";

/** A part of a model's answer, whatever tools it had. */
type Part = Response.StreamPart<Record<string, never>>;

/** The most characters of a first message a model reads to name its thread. */
const read = 1000;

/** The most words and characters of a title a model wrote: more is an answer, not a name. */
const words = 12;
const length = 60;

const instructions = `Name this conversation so its user finds it in a list.
- 3 to 7 words, in sentence case, in the language of the message.
- Keep names, numbers and technical terms exact.
- No quotes, and no punctuation at the end.
- Never answer the message: name it.
Reply with the title only.`;

/** What asks a model to name the thread that starts with `text`: the message is data to name, not to answer. */
export const prompt = (text: string): Prompt.Prompt =>
  Prompt.make([
    { role: "system", content: instructions },
    {
      role: "user",
      content: `The message:\n\n${text.slice(0, read).replace(/[\uD800-\uDBFF]$/, "")}`,
    },
  ]);

/** The most of a model's answer read for a title: a name is in its start, and the rest only costs time. */
const answer = 500;

/**
 * The start of what a model writes in `parts`, as far as a title is read. The stream ends there, so a model that
 * answers at length is neither waited on nor asked for the rest.
 */
export const written = <E, R>(parts: Stream.Stream<Response.StreamPartEncoded | Part, E, R>) =>
  parts.pipe(
    Stream.scan(
      () => "",
      (text, part) => (part.type === "text-delta" ? text + part.delta : text),
    ),
    Stream.takeUntil((text) => text.length >= answer),
    Stream.runLast,
    Effect.map(Option.getOrElse(() => "")),
  );

/** What wraps a title or ends it without being part of it. */
const wrapping = /^["'“”‘’«»`*_#\s]+|["'“”‘’«»`*_\s.!?:;,…]+$/g;

/** Characters that show nothing or turn the text around them. */
const unseen = /[\p{Cc}\u200B\u202A-\u202E\u2066-\u2069\uFEFF]/gu;

/** A line as a title: without what wraps it, a `Title:` label, and what wraps the title behind that label. */
const bare = (line: string) =>
  line
    .replaceAll(unseen, "")
    .replaceAll(wrapping, "")
    .replace(/^title\s*:\s*/i, "")
    .replaceAll(wrapping, "");

/**
 * The title in what a model `written`: its first line with words in it, without what it thought first, a label,
 * quotes or the punctuation that ends it. None when no line has a letter or digit, when the thinking never ends,
 * or when the line is too long for a name or more words than one. A line that ends in a colon announces the title
 * and is passed over.
 */
export const cleaned = (written: string): Option.Option<string> => {
  const said = written.slice(0, answer).replaceAll(/<think(ing)?>[\s\S]*?<\/think(ing)?>/g, "");

  if (said.includes("<think")) {
    return Option.none();
  }

  const line = said
    .split(/[\r\n]+/)
    .filter((each) => !each.trimEnd().endsWith(":"))
    .map(bare)
    .find((each) => /[\p{L}\p{N}]/u.test(each));

  return Option.filter(
    Option.fromNullishOr(line),
    (title) => title.length <= length && Array.length(title.split(/\s+/)) <= words,
  );
};

export * as Title from "./title.ts";
