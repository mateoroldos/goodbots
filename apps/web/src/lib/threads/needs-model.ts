import type { Turn } from "@goodbots/domain/turn";
import { Array, Option } from "effect";
import type { Line } from "#lib/threads/lines.ts";

interface Standing {
  readonly turns: ReadonlyArray<Pick<Turn, "status" | "failure">>;
  /** Whether the agent's file names a model, which connecting the install's doesn't change. */
  readonly hasOwnModel: boolean;
  /** Whether a model of the install has its key or sign-in. */
  readonly isSetUp: boolean;
}

/** Whether a thread's last message got no answer because the install has no model that can give one. */
export const needsModel = ({ turns, hasOwnModel, isSetUp }: Standing) =>
  !hasOwnModel &&
  Option.exists(
    Array.last(turns),
    ({ status, failure }) => failure === "signedOut" || (status === "failed" && !isSetUp),
  );

/** `lines` whose last reply says only that: the steps that connect a model stand under it. */
export const endingWithoutModel = (lines: ReadonlyArray<Line>, agent: string) =>
  Array.map(lines, (line, index) =>
    index === lines.length - 1 && "ending" in line
      ? { ...line, ending: `No model could answer for ${agent}. Your message is kept.` }
      : line,
  );
