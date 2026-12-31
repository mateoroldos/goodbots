import { decisionWords } from "#lib/approvals/decision-words.ts";
import type { aboutStatus } from "#lib/projects/projects.remote.ts";
import { starting } from "#lib/schedules/schedule-words.ts";

/** What a project says for a status while nobody wrote one. */
export const noStatus = "No status yet.";

type About = Awaited<ReturnType<typeof aboutStatus>>;

/**
 * What a status may not say, to read under who wrote it and when: the words `before` the title of the call you answered,
 * and the sentences `after` it.
 */
export const sinceWords = ({
  missed,
  finishedThreads,
}: {
  readonly missed:
    | Pick<NonNullable<About["missed"]>, "decision" | "isAfterStatus" | "waiting">
    | undefined;
  readonly finishedThreads: number;
}) => {
  const decided = missed && `you ${decisionWords[missed.decision].toLowerCase()}`;

  const goesOn =
    missed?.waiting &&
    `${missed.waiting.who} goes on once you answer ${missed.waiting.left === 1 ? "the other one" : "the others"}.`;

  const threads = finishedThreads === 1 ? "one thread" : `${finishedThreads} threads`;

  const finished =
    finishedThreads === 0
      ? undefined
      : missed?.isAfterStatus
        ? `${starting(threads)} finished too.`
        : `Since then, ${threads} finished.`;

  return {
    before:
      missed &&
      (missed.isAfterStatus ? `Since then, ${decided}` : `It may leave out that ${decided}`),
    after: [goesOn, finished].filter((sentence) => sentence !== undefined).join(" "),
  };
};
