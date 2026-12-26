import { Array, Number, Order, Record, Redacted } from "effect";

/** Secrets by name. */
export type Secrets = Readonly<Record<string, Redacted.Redacted>>;

/** A shorter value is part of too many words to be taken out. */
const shortest = 4;

/** One way a secret is written. */
interface Form {
  readonly text: string;
  readonly name: string;
}

/** `text` as JSON writes it, without the quotes around it. */
const inJson = (text: string) => JSON.stringify(text).slice(1, -1);

/** The longest first, as one value can begin another. */
const formsOf = (secrets: Secrets): ReadonlyArray<Form> =>
  Array.sortWith(
    Array.flatMap(Record.toEntries(secrets), ([name, secret]) => {
      // Few programs say the line break a variable can end in, and what stands before it is in both.
      const value = Redacted.value(secret).replace(/[\r\n]+$/, "");

      return value.length < shortest
        ? []
        : [
            { text: value, name },
            { text: encodeURIComponent(value), name },
            { text: inJson(value), name },
            { text: inJson(inJson(value)), name },
          ];
    }),
    ({ text }) => text.length,
    Order.flip(Number.Order),
  );

const escaped = ({ text }: Form) => text.replaceAll(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`);

/** Where `text` ends without the start of a value it was cut in, which isn't in the middle of a whole one. */
const endOf = (text: string, forms: Array.NonEmptyReadonlyArray<Form>, any: RegExp) => {
  const wholes = [...text.matchAll(any)];

  for (let at = Math.max(0, text.length - forms[0].text.length); at < text.length; at++) {
    const rest = text.slice(at);

    if (
      Array.some(forms, (form) => form.text !== rest && form.text.startsWith(rest)) &&
      !Array.some(wholes, ({ index, 0: whole }) => index < at && at < index + whole.length)
    ) {
      return at;
    }
  }

  return text.length;
};

/**
 * `text` with each secret's value replaced by its name, `[STRIPE_KEY]`: as it is, as an address writes it and as JSON
 * does, also inside a text that JSON holds. For what a program that was given `secrets` says, before it is stored,
 * logged or shown. When `isCut`, the text went on, so an end that begins a value is dropped too.
 *
 * It catches a program that repeats a secret, not one that hides it: a value split, shortened, hashed or encoded
 * another way stays, and so does one under four characters.
 */
export const hidden = (text: string, secrets: Secrets, { isCut }: { readonly isCut: boolean }) => {
  const forms = formsOf(secrets);

  if (!Array.isReadonlyArrayNonEmpty(forms)) {
    return text;
  }

  const names = new Map(Array.map(forms, ({ text, name }) => [text, name]));
  const any = new RegExp(Array.join(Array.map(forms, escaped), "|"), "g");

  return text
    .slice(0, isCut ? endOf(text, forms, any) : undefined)
    .replaceAll(any, (form) => `[${names.get(form)}]`);
};

export * as SecretText from "./secret-text.ts";
