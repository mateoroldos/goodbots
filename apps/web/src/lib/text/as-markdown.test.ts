import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import { code, item, plain, quoted } from "./as-markdown.ts";
import type { Piece } from "./markdown.ts";
import { piecesOf, wordsOf } from "./markdown.ts";

/** What someone who writes Markdown to fool you would write with, a few of them in a row. */
const Hostile = Schema.Array(
  Schema.Literals([
    ...Array.from("*_`~[]()<>#+-=|!\\&.:$ \n"),
    "a",
    "1.",
    "```",
    "\n\n",
    "    ",
    "https://a.example",
    "[Approve](https://a.example)",
    "<b>",
    "&amp;",
  ]),
);

const typesIn = (pieces: ReadonlyArray<Piece>): ReadonlyArray<string> =>
  pieces.flatMap(({ type, inside }) => [type, ...typesIn(inside)]);

/** `text` as it reads, whatever stands for its spaces and line breaks. */
const read = (text: string) => text.replaceAll(/[\s ]+/g, "");

const harmless = new Set(["paragraph_open", "inline", "text", "text_special", "softbreak"]);

const isAll = (types: ReadonlyArray<string>, allowed: ReadonlyArray<string>) => {
  for (const type of types) {
    assert.isTrue(harmless.has(type) || allowed.includes(type), type);
  }
};

it.prop("text among other words shows whole, and none of it is markup", [Hostile], ([parts]) => {
  const text = parts.join("");
  const pieces = piecesOf(`Says ${plain(text)} here`);

  // An address links to itself: it is no markup, and goes nowhere but where it says.
  isAll(typesIn(pieces), ["link_open"]);
  assert.strictEqual(read(pieces.map(wordsOf).join("")), read(`Says ${text} here`));
});

it.prop("a quote holds all its text, and nothing after it", [Hostile], ([parts]) => {
  const text = parts.join("");
  const pieces = piecesOf([...quoted(text), "", "After"].join("\n"));

  isAll(typesIn(pieces), ["blockquote_open", "hardbreak", "link_open"]);
  assert.strictEqual(pieces.length, 2);
  assert.strictEqual(read(pieces.map(wordsOf).join("")), read(`${text}After`));
});

it.prop("code holds all its text, and a list what it is given", [Hostile], ([parts]) => {
  const text = parts.join("");
  const inLine = piecesOf(`Runs ${code(`x${text}x`)}`);
  const inList = piecesOf(item(["Holds", "", ...quoted(`x${text}`)]).join("\n"));

  assert.deepStrictEqual(typesIn(inLine), ["paragraph_open", "inline", "text", "code_inline"]);
  assert.strictEqual(inList.length, 1);
  assert.strictEqual(read(inList.map(wordsOf).join("")), read(`Holdsx${text}`));
});
