/**
 * How text an agent wrote is shown, so what you read is what is there: characters that show nothing or reorder others
 * are written out as JSON escapes, and right-to-left words keep their place.
 */

/** Shows nothing, or reorders or breaks the text around it. A line break on Windows is `\r\n`, so only a lone `\r` counts. */
const unseen = String.raw`[[\p{Cc}--[\t\n\r]]\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|\r(?!\n)`;

/** A mark that sits above or below its letter, in any script that lends or stacks them. */
const accent = String.raw`[\p{M}&&[\p{sc=Zinh}\p{sc=Thai}\p{sc=Laoo}]]`;

/** A mark past what a language stacks, two accents or four of any: a taller stack draws over the lines around it. */
const piled = String.raw`(?<=${accent}{2})${accent}|(?<=\p{M}{4})\p{M}`;

/** A letter or mark of a script whose spelling uses the zero-width joiners. */
const joined = String.raw`[\p{sc=Arab}\p{sc=Syrc}\p{sc=Deva}\p{sc=Beng}\p{sc=Guru}\p{sc=Gujr}\p{sc=Orya}\p{sc=Taml}\p{sc=Telu}\p{sc=Knda}\p{sc=Mlym}\p{sc=Sinh}\p{sc=Khmr}\p{sc=Mymr}]`;

/** An emoji whole, whatever holds it together, or a joiner inside a word that is spelt with it. */
const spelling = String.raw`\p{RGI_Emoji}|(?<=${joined})[\u200C\u200D](?=${joined})`;

const inWords = new RegExp(`(?<spelling>${spelling})|${unseen}|${piled}`, "gv");

const inCode = new RegExp(String.raw`${unseen}|${piled}|[\p{Zs}--\x20]`, "gv");

/** `text` in one line, without space around it. */
export const oneLine = (text: string) => text.trim().replaceAll(/\s+/g, " ");

/** The start of `text`, at most `most` characters, never half an emoji, and "…" when that isn't all of it. */
export const startOf = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most).replace(/[\uD800-\uDBFF]$/, "")}…` : text;

/** The most characters of a name in goodbots' own sentences. */
const nameChars = 60;

/** A name someone else chose, for a sentence of goodbots': in quotes that nothing in it can close, and never long. */
export const quotedName = (name: string) =>
  `"${startOf(oneLine(name), nameChars).replaceAll(/["“”„‟«»＂″״ʺ❝❞〝〞\\]/g, String.raw`\$&`)}"`;

const escaped = (character: string) =>
  Array.from(
    { length: character.length },
    (_, index) => `\\u${character.charCodeAt(index).toString(16).padStart(4, "0")}`,
  ).join("");

/** `text` for reading: emoji and every language's spelling stay as they are. */
export const readable = (text: string) =>
  text.replaceAll(inWords, (found, spelt: string | undefined) => spelt ?? escaped(found));

/** `text` to check character by character: only a plain space shows as one, and an emoji shows what joins it. */
export const exact = (text: string) => text.replaceAll(inCode, escaped);

/** Letters of the right-to-left scripts, with their marks and digits, by the blocks Unicode keeps for them. */
const rightToLeft = String.raw`\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}`;

const firstLetter = new RegExp(String.raw`[${rightToLeft}]|\p{L}`, "u");

const isRightToLeft = new RegExp(`[${rightToLeft}]`, "u");

/** Words of the right-to-left scripts in a row. */
const rightToLeftWords = new RegExp(`([${rightToLeft}]+(?: +[${rightToLeft}]+)*)`, "u");

/**
 * Words of the other scripts in a row, from the first with a letter, such as a command. The signs before it are its own
 * only after a space, and the sentence's stop after it never is. A long run of digits is tried once, from its start.
 */
const otherWords = new RegExp(
  String.raw`((?:(?<=^|\s)(?:(?!\p{L})[^${rightToLeft}\s])*|(?<!\p{N})\p{N}*)(?![${rightToLeft}])\p{L}[^${rightToLeft}\s]*(?: +[^${rightToLeft}\s]+)*(?<![.,;:!?]))`,
  "u",
);

/** Text cut where its direction turns. An `apart` piece is laid out on its own, so it can't reorder the others. */
export interface Directed {
  readonly dir: "ltr" | "rtl";
  readonly pieces: ReadonlyArray<{ readonly text: string; readonly apart: boolean }>;
}

/**
 * `text` in the direction its first letter reads. A browser alone would show `/home/אבג/123/דהו` as
 * `/home/דהו/123/אבג`: it takes the numbers and signs between right-to-left words as theirs.
 */
export const directed = (text: string): Directed => {
  if (!isRightToLeft.test(text)) {
    return { dir: "ltr", pieces: [{ text, apart: false }] };
  }

  const dir = isRightToLeft.test(firstLetter.exec(text)?.[0] ?? "") ? "rtl" : "ltr";

  // Splitting on a pattern with one group puts what it matched at the odd places.
  const pieces = text
    .split(dir === "rtl" ? otherWords : rightToLeftWords)
    .map((piece, index) => ({ text: piece, apart: index % 2 === 1 }));

  return { dir, pieces };
};
