/** What goodbots asks the runner, on its stdin: what a file says it is. */
export interface Asked {
  /** The tool's file, as an absolute path. */
  readonly file: string;
}

/** What a tool file says it is. */
export interface Described {
  readonly _tag: "Described";
  readonly description: string;
  /** JSON Schema of an object. */
  readonly parameters: { readonly [keyword: string]: unknown };
  readonly readOnly: boolean;
  readonly secrets: ReadonlyArray<string>;
}

/** What the runner answers: a line of JSON, on its descriptor 3, so a tool can print what it likes. */
export type Reply = Described;
