import { assert, it } from "@effect/vitest";
import { Array, Result, Schema } from "effect";
import { WebUrl } from "./web.ts";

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
