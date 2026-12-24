import { WebUrl } from "@goodbots/domain/web";
import { Schema } from "effect";
import MarkdownIt from "markdown-it";

/** The parser drops what is nested deeper. */
const maxNesting = 20;

/**
 * Only what is enabled is markup: the rest stays as it was written, HTML too. An image is a `!` and a link: loading it
 * would send its address, and what the agent read with it. Dashes under a text don't make it a heading, or each list
 * would flash as one while the agent writes it.
 */
const markdown = new MarkdownIt("zero", { linkify: true, maxNesting }).enable([
  "autolink",
  "backticks",
  "balance_pairs",
  "blockquote",
  "code",
  "emphasis",
  "escape",
  "fence",
  "heading",
  "hr",
  "link",
  "linkify",
  "list",
  "newline",
  "table",
]);

markdown.validateLink = Schema.is(WebUrl);

/** A piece of Markdown, with the pieces inside it. */
export interface Piece {
  readonly type: string;
  /** Its HTML element, empty for text. */
  readonly tag: string;
  readonly isBlock: boolean;
  readonly text: string;
  readonly attributes: Readonly<Record<string, string | number>>;
  readonly inside: ReadonlyArray<Piece>;
}

type Tokens = ReturnType<typeof markdown.parse>;

/** The parser lists what opens and what closes in a row. */
const nested = (tokens: Tokens): ReadonlyArray<Piece> => {
  const top: Array<Piece> = [];
  const open = [top];

  for (const token of tokens) {
    if (token.nesting === -1) {
      open.pop();
      continue;
    }

    const inside = [...nested(token.children ?? [])];

    open.at(-1)?.push({
      type: token.type,
      // Hidden: a paragraph in a list whose items stand close together.
      tag: token.hidden ? "" : token.tag,
      isBlock: token.block,
      text: token.children === null ? token.content : "",
      attributes: Object.fromEntries(token.attrs ?? []),
      inside,
    });

    if (token.nesting === 1) {
      open.push(inside);
    }
  }

  return top;
};

/** The Markdown in `text`, or `text` as one piece when it is nested too deep to read whole. */
export const piecesOf = (text: string): ReadonlyArray<Piece> => {
  const tokens = markdown.parse(text, {});

  return tokens.some(({ level }) => level === maxNesting - 1)
    ? [{ type: "text", tag: "", isBlock: true, text, attributes: {}, inside: [] }]
    : nested(tokens);
};

/** A piece's words, without its markup. */
export const wordsOf = ({ text, inside }: Piece): string => text + inside.map(wordsOf).join("");
