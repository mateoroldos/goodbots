import { decisionWords } from "#lib/approvals/decision-words.ts";
import type { aboutStatus } from "#lib/projects/projects.remote.ts";
import { countWords } from "#lib/text/count-words.ts";

type About = Awaited<ReturnType<typeof aboutStatus>>;

/**
 * An answer of yours that a status may miss: the words `before` the title of its call, and the sentence `after` it when
 * its agent waits for more.
 */
export const unheardWords = ({
  decision,
  isAfterStatus,
  waiting,
}: Pick<NonNullable<About["unheard"]>, "decision" | "isAfterStatus" | "waiting">) => {
  const decided = `you ${decisionWords[decision].toLowerCase()}`;

  return {
    before: isAfterStatus ? `Written before ${decided}` : `May leave out that ${decided}`,
    after:
      waiting &&
      `${waiting.who} goes on once you answer ${waiting.left === 1 ? "the other one" : "the others"}.`,
  };
};

/** How many threads ended since a status was said, when any did. */
export const endedWords = (ended: number) =>
  ended === 0
    ? undefined
    : `${countWords(ended)} ${ended === 1 ? "thread" : "threads"} ended since.`;
