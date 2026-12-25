import { assert, it } from "@effect/vitest";
import { Record, Redacted } from "effect";
import { SecretText } from "./secret-text.ts";

const secrets = Record.map({ KEY: "sk-1", LONG_KEY: "sk-1/a+b?(c)", PIN: "123" }, (value) =>
  Redacted.make(value),
);

const whole = { isCut: false };

it("replaces a secret by its name, as it is and as an address writes it", () => {
  assert.strictEqual(
    SecretText.hidden("Used sk-1, sk-1/a+b?(c) and ?key=sk-1%2Fa%2Bb%3F(c)&n=1.", secrets, whole),
    "Used [KEY], [LONG_KEY] and ?key=[LONG_KEY]&n=1.",
  );
});

it("replaces a secret whose characters JSON escapes", () => {
  const pem = { PEM: Redacted.make('-----BEGIN\n"a\\b"') };

  assert.strictEqual(
    SecretText.hidden(JSON.stringify({ key: Redacted.value(pem.PEM) }), pem, whole),
    '{"key":"[PEM]"}',
  );
});

it("leaves a value under four characters, which is in too many words", () => {
  assert.strictEqual(SecretText.hidden("Order 12345", secrets, whole), "Order 12345");
});

it.each([
  ["Used sk-", "Used "],
  // Whole, and the start of a longer one.
  ["k=sk-1%2Fa%2", "k="],
  // The last two characters begin the value again, inside a whole one.
  ["Used abab", "Used [TWICE]"],
])("drops the start of a secret that %s was cut in", (text, expected) => {
  const twice = { ...secrets, TWICE: Redacted.make("abab") };

  assert.strictEqual(SecretText.hidden(text, twice, { isCut: true }), expected);
});
