/** The name of the source of the tools you write: the folder they are in. Every other source is a connection. */
export const ownTools = "tools/";

/** Whether `name` can be a tool's you write: its file's name, without `.ts`. */
export const isOwnToolName = (name: string) => /^[a-z0-9-]{1,64}$/.test(name);

/** Something wrong with a tool or a whole source of them, in sentences for the person. They can hold outside text. */
export interface ToolProblem {
  /** The name of the source it is about: `tools/`, `linear`. */
  readonly source: string;
  /** The tool file at fault, when it is one file: `tools/send-invoice.ts`. */
  readonly file?: string;
  /** "It has a typo at line 2." */
  readonly why: string;
  /** What they can do about it, when there is something. */
  readonly fix?: string;
  /** `fix` for an agent, where `fix` holds a path of this machine: goodbots tells an agent none. */
  readonly agentFix?: string;
  /** For a key to save, `fix` in parts, so a page can give the command to copy: "Run this, then paste the key:". */
  readonly save?: { readonly first: string; readonly command: string };
  /** Set when nothing is broken: goodbots only says what it left out for a limit of its own. */
  readonly isLimit?: true;
}

/** A problem as a source says it: `ToolSource.listed` adds which source that is. */
export type SourceProblem = Omit<ToolProblem, "source">;

/** What is wrong and what to do about it: "It has a typo at line 2. Fix it." */
export const sentenceOf = ({ why, fix }: Pick<ToolProblem, "why" | "fix">) =>
  fix === undefined ? why : `${why} ${fix}`;

/** The same for an agent. */
export const agentSentenceOf = ({
  why,
  fix,
  agentFix = fix,
}: Pick<ToolProblem, "why" | "fix" | "agentFix">) =>
  sentenceOf(agentFix === undefined ? { why } : { why, fix: agentFix });

/** `problem` on a line of its own, with what it is about. */
export const lineOf = (problem: ToolProblem) =>
  `${problem.file ?? problem.source}: ${sentenceOf(problem)}`;
