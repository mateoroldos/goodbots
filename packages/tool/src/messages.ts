/** What goodbots asks the runner, on its stdin. `file` is the tool's file, as an absolute path. */
export type Asked =
  | { readonly _tag: "Describe"; readonly file: string }
  | {
      readonly _tag: "Call";
      readonly file: string;
      /** As the model wrote it: the runner checks it. */
      readonly input: unknown;
      /** The value of each secret the tool names. */
      readonly secrets: Readonly<Record<string, string>>;
    };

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

/** What came of a call. */
export type Ended =
  | NoTool
  /** `execute` didn't start: what is wrong with each field. */
  | { readonly _tag: "InputRefused"; readonly issues: string }
  /** `length` is the whole text's, here and in `Threw`: a long one is cut. */
  | { readonly _tag: "Answered"; readonly text: string; readonly length: number }
  | { readonly _tag: "Threw"; readonly message: string; readonly length: number }
  /** `execute` ended, with a value that no text holds. */
  | { readonly _tag: "Unanswerable"; readonly why: string };

/**
 * What the runner answers: a line of JSON each, on its descriptor 3, so a tool can print what it likes. One reply ends
 * a request; `Started` comes before it once `execute` starts, and from there on, no reply means that nobody knows.
 */
export type Reply = Described | Ended | { readonly _tag: "Started" };
