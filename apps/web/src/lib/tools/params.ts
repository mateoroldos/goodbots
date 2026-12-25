import { Array, Predicate, Record, Schema, String } from "effect";
import { exact, readable } from "#lib/text/agent-text.ts";

/** Params as the JSON they arrived as, so one that isn't is a defect. */
export const jsonOf = Schema.decodeUnknownSync(Schema.Json);

/** A param's value for reading. Its text is an agent's: render it as text, never as HTML or a link. */
export type Shown =
  | { readonly kind: "text"; readonly text: string }
  /** Nothing is there: null, or an empty text, list or object. */
  | { readonly kind: "nothing"; readonly text: string }
  | { readonly kind: "list"; readonly items: ReadonlyArray<Shown> }
  | { readonly kind: "fields"; readonly fields: ReadonlyArray<Field> }
  /** Nested too deep to lay out, so as it is. */
  | { readonly kind: "json"; readonly text: string };

export interface Field {
  readonly label: string;
  readonly value: Shown;
}

/** Text in quotes when it is blank or spelt like a value that isn't text: without them it would read as that. */
const quotedIfUnclear = (text: string) =>
  /^(?:\s*|null|empty|true|false)$/.test(text) ? JSON.stringify(text) : text;

/** `file_path` and `filePath` as "File path". Nothing for a name that isn't spelt so. */
export const inWords = (name: string) =>
  /^[a-z][a-zA-Z\d]*(_[a-z\d]+)*$/.test(name)
    ? String.capitalize(
        name
          .replaceAll("_", " ")
          .replaceAll(
            /([a-z\d])([A-Z])(?![A-Z])/g,
            (_, before: string, after: string) => `${before} ${after.toLowerCase()}`,
          ),
      )
    : undefined;

/** A param's name in words. One that isn't spelt as a name may be data, so it stays as written. */
const labelOf = (key: string) => inWords(key) ?? quotedIfUnclear(readable(key));

/** How many levels of lists and objects are laid out: more leave no room for the words on a phone. */
const levels = 3;

export const isItems = (value: Schema.Json): value is Schema.JsonArray => Array.isArray(value);

export const isFields = (value: Schema.Json): value is Schema.JsonObject =>
  Predicate.isObject(value);

const shownOf = (value: Schema.Json, level = 0): Shown => {
  if (value === null) {
    return { kind: "nothing", text: "null" };
  }

  if (value === "") {
    return { kind: "nothing", text: "empty" };
  }

  if (!isItems(value) && !isFields(value)) {
    return {
      kind: "text",
      text: Predicate.isString(value) ? quotedIfUnclear(readable(value)) : `${value}`,
    };
  }

  if (Object.keys(value).length === 0) {
    return { kind: "nothing", text: "empty" };
  }

  if (level === levels) {
    return { kind: "json", text: exact(JSON.stringify(value, undefined, 2)) };
  }

  return isFields(value)
    ? { kind: "fields", fields: fieldsOf(value, level + 1) }
    : { kind: "list", items: Array.map(value, (item) => shownOf(item, level + 1)) };
};

/** Two names that would read alike, such as `filePath` and `file_path`, stay as written. */
const fieldsOf = (params: Schema.JsonObject, level = 0): ReadonlyArray<Field> => {
  const alike = Array.groupBy(Object.keys(params), labelOf);

  return Object.entries(params).map(([key, value]) => {
    const label = labelOf(key);

    return {
      label: alike[label]?.length === 1 ? label : quotedIfUnclear(readable(key)),
      value: shownOf(value, level),
    };
  });
};

/** The params but those named, which the view shows elsewhere. Params that aren't an object are one field. */
export const restOf = (params: Schema.Json, elsewhere: ReadonlyArray<string> = []) =>
  isFields(params)
    ? fieldsOf(Record.filter(params, (_, key) => !elsewhere.includes(key)))
    : [{ label: "Params", value: shownOf(params) }];
