/** Something wrong with a tool or a whole source of them, in sentences for the person. They can hold outside text. */
export interface Problem {
  /** The file or connection at fault: `tools/send-invoice.ts`, `linear`. */
  readonly of: string;
  /** "It has a typo at line 2." */
  readonly why: string;
  /** What they can do about it, when there is something. */
  readonly fix?: string;
}
