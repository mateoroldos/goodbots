import type { aboutStatus } from "#lib/projects/projects.remote.ts";

type About = Awaited<ReturnType<typeof aboutStatus>>;

const counts = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/**
 * What happened since a status was said, in sentences. Never what it says or leaves out: goodbots can't tell.
 * `unheard` is there when it may miss an answer of yours, `ended` when threads ended.
 */
export const sinceWords = ({
  written,
  unheard,
  ended,
}: {
  readonly written: unknown;
  readonly unheard: About["unheard"];
  readonly ended: number;
}) => {
  if (written === undefined) {
    const unwritten = "No agent has set a status yet.";

    return {
      unheard: unheard && unwritten,
      ended: !unheard && ended > 0 ? unwritten : undefined,
    };
  }

  return { unheard: unheard && unheardWords(unheard), ended: endedWords(ended) };
};

const unheardWords = ({ isAfterStatus, waiting }: NonNullable<About["unheard"]>) => {
  const missing = isAfterStatus
    ? "Written before your latest answer."
    : "May leave out an answer you gave.";

  return waiting
    ? `${missing} ${waiting.who} goes on once you answer ${waiting.left === 1 ? "the other one" : "the others"}.`
    : missing;
};

const endedWords = (ended: number) => {
  if (ended === 0) {
    return undefined;
  }

  return ended === 1
    ? "One thread ended since."
    : `${counts[ended - 2] ?? ended} threads ended since.`;
};
