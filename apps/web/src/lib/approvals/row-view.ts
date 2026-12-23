import { RuledBy } from "@goodbots/domain/rule";
import type { Asked, CallView } from "#lib/tools/call-view.ts";
import { isFields, isItems, jsonOf } from "#lib/tools/params.ts";
import type { Schema } from "effect";
import { Array, Option, Order, Predicate } from "effect";
import { readable } from "#lib/text/agent-text.ts";

/** What an approval's row in the list shows besides the call's title. */
export type RowView = Approve | Review;

/** A row to approve on its own: with the title, it shows everything the approval would allow, in full. */
export interface Approve {
  readonly kind: "approve";
  readonly detail: string;
  /** Whether `detail` is an address, rather than words to read. */
  readonly isAddress: boolean;
  /** What the call acts on, when `detail` doesn't say it. */
  readonly on: string | undefined;
}

/** A row to open first. */
export interface Review {
  readonly kind: "review";
  /** What it acts on, in short, to tell it from the others of its tool. */
  readonly about: string | undefined;
}

/** The most letters a row that approves takes, before and in its detail, so it stays a few lines. */
const most = { heading: 84, detail: 144 };

/** Whether `text` is short enough, without line breaks or runs of spaces: a row would hide them. */
const fits = (letters: number, text: string) =>
  text.length <= letters && !/[^\S ]| {2}|^ | $/.test(text);

/**
 * Whether it asks only because a rule always does. Any other reason is one to read first: an address that isn't in
 * the thread, outside text the thread has read, an agent that repeats itself, or a site that would be allowed from then on.
 */
const isRoutine = (ruledBy: RuledBy | undefined) =>
  ruledBy !== undefined &&
  RuledBy.match(ruledBy, {
    Default: () => true,
    AgentFile: ({ rule }) => rule === "ask",
    InstallFile: ({ rule }) => rule === "ask",
    InstallUnreadable: () => false,
    ManyCalls: () => false,
    NewSite: () => false,
    NotInThread: () => false,
  });

/** Params that say what will run, and those that only tell of it, in the agent's own words. */
const runs = /^(?:command|cmd|code|script)$/i;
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

/** `text` in one line, without its middle when it is long: paths and commands differ at their ends. */
const inShort = (text: string) => {
  const letters = Array.fromIterable(text.trim().replaceAll(/\s+/g, " "));

  return letters.length > 40
    ? `${letters.slice(0, 16).join("")}…${letters.slice(-23).join("")}`
    : letters.join("");
};

/**
 * The row of a call, from its words and what the row says `beside` them: who asks, and the project. It can be approved
 * there only when goodbots knows the tool, nothing is left that the row doesn't show, and it all fits.
 */
export const rowView = (
  asked: Asked,
  { title, on, words, rest }: CallView,
  beside: { readonly project: string | undefined; readonly who: string },
): RowView => {
  const detail = words ?? on;
  const alsoOn = words && on;

  const canApprove =
    !asked.isOutside &&
    rest.length === 0 &&
    asked.readOutside !== true &&
    isRoutine(asked.ruledBy) &&
    fits(
      most.heading,
      Array.filter([title, alsoOn, beside.project, beside.who], Predicate.isNotUndefined).join(
        " · ",
      ),
    );

  return canApprove && detail !== undefined && fits(most.detail, detail)
    ? { kind: "approve", detail, isAddress: words === undefined, on: alsoOn }
    : {
        kind: "review",
        about: Option.getOrUndefined(
          Option.map(mainText(words ?? on ?? jsonOf(asked.call.params)), (text) =>
            readable(inShort(text)),
          ),
        ),
      };
};
