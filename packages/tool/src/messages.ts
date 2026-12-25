/** What goodbots asks the runner, on its stdin: what a file says it is. */
export interface Asked {
  /** The tool's file, as an absolute path. */
  readonly file: string;
}

/** Why a file gives no tool. */
export type NoTool =
  /** The file, or one it imports, needs a package that isn't installed. */
  | {
      readonly _tag: "MissingPackage";
      readonly name: string;
      /** Whether the folder's `package.json` names it, so that installing brings it back. */
      readonly isListed: boolean;
    }
  /** The file isn't a tool as it is written: why, and how to fix it, in whole sentences. */
  | { readonly _tag: "Refused"; readonly why: string; readonly fix: string };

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
export type Reply = Described | NoTool;
