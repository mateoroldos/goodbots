import type { Schema } from "effect";
import { Array, Option, Order, Predicate } from "effect";
import { readable, startOf } from "#lib/text/agent-text.ts";
import { isFields, isItems } from "#lib/tools/params.ts";

/** Params that say what will run, and those that only tell of it, in the agent's own words. */
export const runs = /^(?:command|cmd|code|script)$/i;
const tells = /^(?:description|explanation|reason)$/i;

const byUse = Order.mapInput(Order.Number, ([key]: readonly [string, Schema.Json]) =>
  runs.test(key) ? 0 : tells.test(key) ? 2 : 1,
);

/**
 * The text that says what a call does: what will run, else the first text in its params, as an agent names what a tool
 * acts on, such as its file, before the rest.
 */
const mainText = (value: Schema.Json): Option.Option<string> => {
  if (Predicate.isString(value)) {
    return Option.filter(Option.some(value), (text) => text.trim() !== "");
  }

  // Words in a list, such as a command and its arguments.
  if (isItems(value) && Array.every(value, Predicate.isString)) {
    return mainText(value.join(" "));
  }

  const inside = isItems(value)
    ? value
    : isFields(value)
      ? Array.map(Array.sort(Object.entries(value), byUse), ([, param]) => param)
      : [];

  return Array.findFirst(inside, mainText);
};

/** `text` in one line of `most` letters, without its middle when it is longer: paths and commands differ at their ends. */
const inShort = (text: string, most: number) => {
  const letters = Array.fromIterable(text.trim().replaceAll(/\s+/g, " "));
  const start = Math.floor(most * 0.4);

  return letters.length > most
    ? `${letters.slice(0, start).join("")}…${letters.slice(start + 1 - most).join("")}`
    : letters.join("");
};

/** The most letters of what a row says a call acts on, and of one value among others. */
const most = { about: 120, value: 40 };

/** What a call with these params acts on, in short, to tell it from the others of its tool. */
export const aboutOf = (params: Schema.Json) =>
  Option.getOrUndefined(
    Option.map(mainText(params), (text) => readable(inShort(text, most.about))),
  );

/** The most characters of a call's params that one line shows. */
const lineChars = 200;

/** Text in quotes, so it can't pass for what stands around it. */
const quoted = (value: Schema.Json) =>
  Predicate.isString(value)
    ? JSON.stringify(inShort(value, most.value))
    : inShort(JSON.stringify(value), most.value);

/** A call's params in one line, each with its name: `client "Tomi", amount 100`. Nothing when it has none. */
export const paramsInLine = (params: Schema.Json) => {
  const line = isFields(params)
    ? Array.map(
        Object.entries(params),
        // A name that isn't spelt as one could pass for a param and its value.
        ([key, value]) => `${/^[\w-]+$/.test(key) ? key : quoted(key)} ${quoted(value)}`,
      ).join(", ")
    : quoted(params);

  return line === "" ? undefined : readable(startOf(line, lineChars));
};
