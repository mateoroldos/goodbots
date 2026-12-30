import { RuledBy } from "@goodbots/domain/rule";
import type { Asked, CallView } from "#lib/tools/call-view.ts";
import { aboutOf } from "#lib/tools/about.ts";
import { jsonOf } from "#lib/tools/params.ts";
import { Array, Predicate } from "effect";

/** What an approval's row in the list shows besides the call's title. */
export type RowView = Approve | Review;

/** A row to approve on its own: with the title, it shows everything the approval would allow, in full. */
export interface Approve {
  readonly kind: "approve";
  readonly detail: string;
  /** The title of the schedule it is about. Its agent chose it, so it always stands under its own label. */
  readonly schedule: string | undefined;
  /** What `detail` replaces, while the call waits. */
  readonly was: string | undefined;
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
const most = { heading: 112, detail: 144 };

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

/**
 * The row of a call, from its words and what the row says `beside` them: who asks, and the project. It can be approved
 * there only when goodbots knows the tool, nothing is left that the row doesn't show, and it all fits.
 */
export const rowView = (
  asked: Asked,
  { title, schedule, on, was, words, rest }: CallView,
  beside: { readonly project: string | undefined; readonly who: string },
): RowView => {
  // Never a schedule's title: it could say another time than the call does.
  const detail = words ?? on;
  const alsoOn = words && on;

  const canApprove =
    !asked.isOutside &&
    rest.length === 0 &&
    was?.on === undefined &&
    asked.read === undefined &&
    asked.given === undefined &&
    isRoutine(asked.ruledBy) &&
    fits(
      most.heading,
      Array.filter([title, alsoOn, beside.project, beside.who], Predicate.isNotUndefined).join(
        " · ",
      ),
    );

  return canApprove &&
    detail !== undefined &&
    fits(
      most.detail,
      Array.filter([schedule, was?.words, detail], Predicate.isNotUndefined).join(" "),
    )
    ? {
        kind: "approve",
        detail,
        schedule,
        was: was?.words,
        isAddress: words === undefined && schedule === undefined,
        on: alsoOn,
      }
    : {
        kind: "review",
        about: aboutOf(
          schedule === undefined
            ? (words ?? on ?? jsonOf(asked.call.params))
            : `Schedule: ${schedule}`,
        ),
      };
};
