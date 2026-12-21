import { assert, it } from "@effect/vitest";
import { Array, Result, Schema } from "effect";
import { keyOf, urlsIn, WebUrl } from "./web.ts";

it("takes http and https addresses, and tells the rest why not", () => {
  const read = Schema.decodeUnknownResult(WebUrl);

  const why = (raw: string) =>
    Result.match(read(raw), { onSuccess: () => "", onFailure: ({ message }) => message });

  assert.deepStrictEqual(
    Array.map(
      [
        "https://example.org/a?b=1#c",
        "http://example.org:8080/",
        "example.org/page",
        "ftp://example.org/file",
        "file:///etc/passwd",
        "https://user:secret@example.org/",
        "https://example.org/a\n2. [Fake](https://evil.example)",
        "\u0001https://example.org/",
        "https://example.org/\u202Egnp.exe",
        String.raw`https:\\example.org\a`,
        "https:example.org",
        `https://example.org/${"a".repeat(2048)}`,
      ],
      why,
    ),
    [
      "",
      "",
      "This isn't a web address. Write it whole, such as https://example.org/page.",
      "A web address starts with http:// or https://.",
      "A web address starts with http:// or https://.",
      "A web address can't carry a user name or a password.",
      "A web address has no spaces, line breaks, backslashes or control characters.",
      "A web address has no spaces, line breaks, backslashes or control characters.",
      "A web address has no spaces, line breaks, backslashes or control characters.",
      "A web address has no spaces, line breaks, backslashes or control characters.",
      "A web address starts with http:// or https://.",
      "Expected a value with a length of at most 2048",
    ],
  );
});

const Host = Schema.Literals([
  "example.org",
  "docs.example.co.uk",
  "xn--bcher-kva.de",
  "a.org:8080",
]);

const Path = Schema.Literals(["", "/a", "/a/b.html", "/wiki/Foo_(bar)", "/~user/x", "/a%2Fb/c"]);
const Query = Schema.Literals(["", "?b=1&c=2", "?q=a+b&utm_source=x"]);

it.prop(
  "gives one key to addresses that differ only in scheme, fragment, host case, trailing dot, one trailing slash or a needless escape, and another once a parameter is added",
  [
    Host,
    Path,
    Query,
    Schema.Boolean,
    Schema.Boolean,
    Schema.Boolean,
    Schema.Boolean,
    Schema.Boolean,
    Schema.Boolean,
  ],
  ([host, path, query, scheme, fragment, upper, dot, slash, escape]) => {
    const [name = "", port] = host.split(":");

    const variant = WebUrl.make(
      `${scheme ? "http" : "https"}://${upper ? name.toUpperCase() : name}${dot ? "." : ""}${port === undefined ? "" : `:${port}`}${
        escape
          ? path.replace("~", "%7E").replace("a", "%61").replace("(", "%28").replace(")", "%29")
          : path
      }${slash && path !== "" ? "/" : ""}${query}${fragment ? "#part" : ""}`,
    );

    const plain = WebUrl.make(`https://${host}${path}${query}`);

    assert.strictEqual(keyOf(variant), keyOf(plain));
    assert.notStrictEqual(
      keyOf(WebUrl.make(`${plain}${query === "" ? "?" : "&"}x=1`)),
      keyOf(plain),
    );
  },
);

it("keeps apart addresses that reach different pages", () => {
  const keys = Array.map(
    [
      "https://a.org/docs",
      "https://www.a.org/docs",
      "https://a.org:8443/docs",
      "https://a.org/docs?b=1&c=2",
      "https://a.org/docs?c=2&b=1",
      "https://a.org/docs%2Fx",
      "https://a.org/docs/x",
      "https://a.org/docs//",
      "https://a.org/Docs",
    ],
    (address) => keyOf(WebUrl.make(address)),
  );

  assert.deepStrictEqual(keys, [
    "a.org/docs",
    "www.a.org/docs",
    "a.org:8443/docs",
    "a.org/docs?b=1&c=2",
    "a.org/docs?c=2&b=1",
    "a.org/docs%2Fx",
    "a.org/docs/x",
    "a.org/docs/",
    "a.org/Docs",
  ]);
});

it.prop(
  "finds an address written in a sentence, a markdown link, angle brackets, quotes or parentheses, without the punctuation around it",
  [Host, Path, Query, Schema.Literals([".", ",", "!", "?", ";", ":", ""])],
  ([host, path, query, end]) => {
    const address = `https://${host}${path === "" && query === "" ? "/" : path}${query}`;

    for (const text of [
      `See ${address}${end} It says more.`,
      `[the page](${address})${end}`,
      `<${address}>${end}`,
      `He wrote "${address}"${end}`,
      `(as in ${address})${end}`,
      `1. [Title](${address})\n   extract`,
    ]) {
      const found: ReadonlyArray<string> = urlsIn(text);

      assert.deepStrictEqual(found, [address], text);
    }
  },
);

it("finds every address in a text, and none that isn't a web address", () => {
  const found: ReadonlyArray<string> = urlsIn(
    "https://a.org/x and HTTP://B.org/y), not ftp://c.org/z, not https://user:pw@d.org/, not example.org/page, but `https://e.org/q?a=(1)`.",
  );

  assert.deepStrictEqual(found, ["https://a.org/x", "HTTP://B.org/y", "https://e.org/q?a=(1)"]);
});

it("reads a page of closing parentheses in the time it takes to read it once", () => {
  const started = performance.now();

  const found: ReadonlyArray<string> = urlsIn(
    `https://a.org/x${")".repeat(200_000)} and (https://b.org/y)`,
  );

  assert.deepStrictEqual(found, ["https://a.org/x", "https://b.org/y"]);
  assert.isBelow(performance.now() - started, 1000);
});
