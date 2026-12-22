import { RuledBy } from "@goodbots/domain/rule";
import type { Around, Asked } from "#lib/approvals/call-view.ts";
import { callView, isFields, isItems, jsonOf } from "#lib/approvals/call-view.ts";
import type { Schema } from "effect";
import { Array, Option, Order, Predicate } from "effect";
import { readable } from "#lib/text/agent-text.ts";

/** What an approval's row in the list shows besides the call's title. */
export interface RowView {
  /** What a row to open first acts on, in short, to tell it from the others of its tool. */
  readonly about: string | undefined;
  readonly beside: Beside;
  /** What the row shows to be approved on its own. Without it, you open the approval first. */
  readonly quick: Quick | undefined;
}

/** What a row says after its title, in this order. */
export interface Beside {
  /** What the call acts on, when a row to approve doesn't say it elsewhere. */
  readonly on: string | undefined;
  readonly project: string | undefined;
  readonly who: string;
}

/** With the title and what is beside it, everything the approval would allow, in full. */
export interface Quick {
  readonly detail: string;
  /** Whether `detail` is an address, rather than words to read. */
  readonly isAddress: boolean;
}

/** About how many small letters fit on a desktop, in the line of the title and in the two of what follows. */
const most = { heading: 84, detail: 144 };

/** Letters that can be twice as wide as a small one: capitals, and all but Latin, Greek and Cyrillic. */
const wide = /\p{Lu}|[^\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}\p{P}\u0020-\u007E]/gu;

/** One letter as wide as a word or more: a phrase in Arabic, a long dash, a cuneiform sign. */
const huge = /[\uFDF0-\uFDFF\u2E3A\u2E3B\p{sc=Xsux}]/u;

/** Whether `text` is as wide as `letters` at most. Line breaks and runs of spaces don't fit: a row would hide them. */
const fits = (letters: number, text: string) =>
  !/[^\S ]| {2}|^ | $/.test(text) &&
  !huge.test(text) &&
  text.length + (text.match(wide)?.length ?? 0) <= letters;

/**
 * Whether it asks only because a rule always does. Any other reason is one to read first: an address that isn't in
 * the thread, text from the web, or a site that would be allowed from then on.
 */
const isRoutine = (ruledBy: RuledBy | undefined) =>
  ruledBy !== undefined &&
  RuledBy.match(ruledBy, {
    Default: () => true,
    AgentFile: () => true,
    InstallFile: () => true,
    InstallUnreadable: () => false,
    ReadOutside: () => false,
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
 * The row of a call that `who` asks for. It can be approved there only when goodbots knows the tool, nothing is left
 * that the row doesn't show, and it all fits.
 */
export const rowView = (asked: Asked, around: Around, who: string): RowView => {
  const { title, on, words, rest } = callView(asked, around);
  const { project } = around;

  const by = {
    project: project && readable(project.title),
    who: asked.isOutside ? `${who}, outside goodbots` : who,
  };

  const detail = words ?? on;
  const beside: Beside = { on: words && on, ...by };

  const canApprove =
    !asked.isOutside &&
    rest.length === 0 &&
    isRoutine(asked.ruledBy) &&
    fits(
      most.heading,
      Array.filter([title, beside.on, beside.project, beside.who], Predicate.isNotUndefined).join(
        " · ",
      ),
    );

  return canApprove && detail !== undefined && fits(most.detail, detail)
    ? { about: undefined, beside, quick: { detail, isAddress: words === undefined } }
    : {
        about: Option.getOrUndefined(
          Option.map(mainText(words ?? on ?? jsonOf(asked.call.params)), (text) =>
            readable(inShort(text)),
          ),
        ),
        beside: { on: undefined, ...by },
        quick: undefined,
      };
};
