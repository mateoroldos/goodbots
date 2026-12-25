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
}

/** A problem as a source says it: `ToolSource.listed` adds which source that is. */
export type SourceProblem = Omit<ToolProblem, "source">;
