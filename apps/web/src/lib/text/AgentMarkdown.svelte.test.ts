// @vitest-environment happy-dom
import { flushSync, mount, unmount } from "svelte";
import { afterEach, assert, beforeEach, it } from "vitest";
import AgentMarkdown from "./AgentMarkdown.svelte";

const props = $state({ text: "" });

let shown: Record<string, never>;

beforeEach(() => {
  shown = mount(AgentMarkdown, { target: document.body, props });
});

afterEach(() => unmount(shown));

/** What the page shows for `text`. */
const show = (text: string) => {
  props.text = text;
  flushSync();

  return document.body.textContent.trim();
};

const links = () =>
  [...document.querySelectorAll("a")].map((link) => [
    link.textContent.replace("\u00A0", " → "),
    link.getAttribute("href"),
  ]);

it("a link says the site it goes to, unless its words are its address", () => {
  show(
    [
      "[Prices](https://tap.pt/a)",
      "[https://bank.com](https://evil.com/?q=1)",
      "[**bank.com**](https://bank.com.evil.com)",
      "[https://a.org](https://a.org)",
      "<https://b.org/c>",
      "https://d.org/e.",
      "https://аpple.com",
      "https://xn--pple-43d.com",
      "https://bank.com@evil.com",
      "[https://bank.com%2eevil.com](https://bank.com%2eevil.com)",
      "[Pay <https://bank.com>](https://evil.com)",
      "![Chart](https://evil.com/a.png)",
    ].join("\n"),
  );

  assert.deepStrictEqual(links(), [
    ["Prices → tap.pt", "https://tap.pt/a"],
    ["https://bank.com → evil.com", "https://evil.com/?q=1"],
    ["bank.com → bank.com.evil.com", "https://bank.com.evil.com"],
    ["https://a.org", "https://a.org"],
    ["https://b.org/c", "https://b.org/c"],
    ["https://d.org/e", "https://d.org/e"],
    ["https://аpple.com → xn--pple-43d.com", "https://xn--pple-43d.com"],
    ["https://аpple.com → xn--pple-43d.com", "https://xn--pple-43d.com"],
    ["https://bank.com", "https://bank.com"],
    ["https://bank.com%2eevil.com → bank.com.evil.com", "https://bank.com%2eevil.com"],
    ["Pay <https://bank.com> → evil.com", "https://evil.com"],
    ["Chart → evil.com", "https://evil.com/a.png"],
  ]);

  assert.isNull(document.querySelector("img"));
});

it("what isn't markup here stays as it was written", () => {
  for (const text of [
    "<img src=//evil.com/a.png onerror=alert(1)>",
    "<!-- hidden -->",
    "[a](javascript:alert(1))",
    "[a](data:text/html,b)",
    "[a](//evil.com)",
    "[a](/settings)",
    "[a]: https:evil.com",
    "a &#x202e; b",
    "~~gone~~",
    "goodbots.yaml or a@b.org",
    "two  spaces",
    "**half",
    `${"> ".repeat(300)}deep`,
    // Few letters, and 100,000 cells over ten tables.
    Array.from(
      { length: 10 },
      () => `${"|a".repeat(100)}\n${"|-".repeat(100)}${"\n|b".repeat(100)}`,
    ).join("\n\n"),
  ]) {
    assert.strictEqual(show(text), text);
    assert.isNull(document.querySelector("a, img, table"));
  }
});

it("a character that shows nothing is in sight in words, links and code", () => {
  const unseen = "\u200B";
  const link = `[${unseen}](https://a.org)`;
  const shown = String.raw`\u200b`;

  assert.strictEqual(
    show(`${unseen} **${unseen}** \`${unseen}\` ${link}\n\n\`\`\`\n${unseen}\n\`\`\``),
    `${shown} ${shown} ${shown} ${shown}\u00A0a.org${shown}`,
  );
});

it("each piece is its own element, with no space added inside a word", () => {
  show(
    "# T\n\na**b**c *d*\ne\n\n3. x\n   - y\n\n> q\n\n---\n\n| h |\n|---|\n| 1 |\n\n```ts\nz\n```\n\nText:\n---",
  );

  assert.deepStrictEqual(
    [...document.querySelectorAll("div > *, div * > *:not(span, bdi, bdo)")].map(
      ({ localName, textContent }) => `${localName} ${textContent.trim()}`,
    ),
    [
      "h2 T",
      "p abc de",
      "strong b",
      "em d",
      "br ",
      "ol xy",
      "li xy",
      "ul y",
      "li y",
      "blockquote q",
      "p q",
      "hr ",
      "div h1",
      "table h1",
      "thead h",
      "tr h",
      "th h",
      "tbody 1",
      "tr 1",
      "td 1",
      "pre z",
      "p Text:",
      "hr ",
    ],
  );

  assert.strictEqual(document.querySelector("ol")?.start, 3);
});

it("a paragraph reads the way its first letter does, its bold words too", () => {
  show("Fares\n\nשלום **עולם**");

  assert.deepStrictEqual(
    [...document.querySelectorAll("p")].map(({ dir }) => dir),
    ["ltr", "rtl"],
  );
});
