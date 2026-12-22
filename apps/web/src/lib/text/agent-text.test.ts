import { assert, it } from "@effect/vitest";
import { directed, exact, readable } from "./agent-text.ts";

it.each([
  {
    what: "a right-to-left override",
    text: "open \u202Etxt.sh",
    shown: String.raw`open \u202etxt.sh`,
  },
  {
    what: "a joiner between Latin letters",
    text: "hi\u200D\u200Cyou",
    shown: String.raw`hi\u200d\u200cyou`,
  },
  { what: "a variation selector", text: "cats\u{E0150}", shown: String.raw`cats\udb40\udd50` },
  { what: "a braille blank", text: "\u2800", shown: String.raw`\u2800` },
  { what: "a lone carriage return", text: "a\rb\r\nc", shown: "a\\u000db\r\nc" },
  {
    what: "an accent past two",
    text: `h${"\u0301".repeat(6)}i`,
    shown: `h${"\u0301".repeat(2)}${String.raw`\u0301\u0301\u0301\u0301`}i`,
  },
])("$what is written out, for reading and in the exact call", ({ text, shown }) => {
  assert.strictEqual(readable(text), shown);
  assert.strictEqual(exact(text), shown);
});

it.each([
  { what: "an emoji family", text: "\u{1F469}\u200D\u{1F467}", shown: String.raw`👩\u200d👧` },
  { what: "a Persian word", text: "می\u200Cخواهم", shown: String.raw`می\u200cخواهم` },
  { what: "a no-break space", text: "10\u00A0h", shown: String.raw`10\u00a0h` },
])("$what reads as written, and the exact call shows what is in it", ({ text, shown }) => {
  assert.strictEqual(readable(text), text);
  assert.strictEqual(exact(text), shown);
});

it.each([
  { what: "Hindi", text: "क्षेत्र में स्वागत है" },
  { what: "Hebrew with its points", text: "שָׁלוֹם" },
  { what: "Vietnamese in separate marks", text: "Việt".normalize("NFD") },
])("$what stays as written, in both", ({ text }) => {
  assert.strictEqual(readable(text), text);
  assert.strictEqual(exact(text), text);
});

const cut = (text: string) => {
  const { dir, pieces } = directed(text);

  return {
    dir,
    whole: pieces.map((piece) => piece.text).join(""),
    apart: pieces.filter(({ apart }) => apart).map((piece) => piece.text),
  };
};

it("right-to-left words are laid out apart in left-to-right text, and other words in right-to-left text", () => {
  assert.deepStrictEqual(cut("/home/אבג/123/דהו/9"), {
    dir: "ltr",
    whole: "/home/אבג/123/דהו/9",
    apart: ["אבג", "דהו"],
  });

  // A number keeps its place in the sentence, as its own language lays it out.
  assert.deepStrictEqual(cut("שלום ב-10:30, /bin/rm -rf /home/x. מחר (GIG)"), {
    dir: "rtl",
    whole: "שלום ב-10:30, /bin/rm -rf /home/x. מחר (GIG)",
    apart: ["/bin/rm -rf /home/x", "(GIG)"],
  });
});
