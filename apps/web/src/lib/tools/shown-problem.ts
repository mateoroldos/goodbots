import type { ToolProblem } from "@goodbots/domain/tool-problem";
import { readable } from "#lib/text/agent-text.ts";

/** What is wrong with a tool or its source, as a page shows it. */
export const shownProblem = ({ source, file, why, fix, save, isLimit }: ToolProblem) => ({
  source,
  /** What it is about: the tool's file, or the whole source. */
  about: readable(file ?? source),
  why: readable(why),
  fix: fix === undefined ? undefined : readable(fix),
  save,
  isLimit: isLimit === true,
});

export type ShownProblem = ReturnType<typeof shownProblem>;
