import { RuledBy } from "@goodbots/domain/rule";
import type { Around, Asked, CallView } from "#lib/approvals/call-view.ts";
import { callView } from "#lib/approvals/call-view.ts";
import { readable } from "#lib/text/agent-text.ts";

/** An approval as its row in the list shows it. */
export interface RowView extends Pick<CallView, "title" | "tool"> {
  /** Who asks and in which project, after what it acts on when a row to approve doesn't say that elsewhere. */
  readonly beside: string;
  /** What the row shows to be approved on its own. Without it, you open the approval first. */
  readonly quick: Quick | undefined;
}

/** With the row's title and what is beside it, everything the approval would allow, in full. */
export interface Quick {
  readonly detail: string;
  /** Whether `detail` is an address, rather than words to read. */
  readonly isAddress: boolean;
  /** What the button says. */
  readonly approve: string;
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

/**
 * The row of a call that `who` asks for. It can be approved there only when goodbots knows the tool, nothing is left
 * that the row doesn't show, and it all fits.
 */
export const rowView = (asked: Asked, around: Around, who: string): RowView => {
  const { title, tool, on, words, rest, approve } = callView(asked, around);
  const { project } = around;

  const by = [
    who,
    ...(asked.isOutside ? ["outside goodbots"] : []),
    ...(project === undefined ? [] : [`in ${readable(project.title)}`]),
  ].join(", ");

  const detail = words ?? on;
  const beside = words === undefined || on === undefined ? by : `${on} · ${by}`;

  const canApprove =
    !asked.isOutside &&
    rest.length === 0 &&
    isRoutine(asked.ruledBy) &&
    fits(most.heading, `${title} ${beside}`);

  return canApprove && detail !== undefined && fits(most.detail, detail)
    ? { title, tool, beside, quick: { detail, isAddress: words === undefined, approve } }
    : { title, tool, beside: by, quick: undefined };
};
