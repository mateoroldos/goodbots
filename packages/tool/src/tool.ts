/**
 * What a tool of your own imports, as `goodbots/tool`. Editors read this file as it is, under your TypeScript settings.
 */

/** A schema of an object that checks a value and describes itself as JSON Schema, as zod's: Standard Schema's two interfaces. */
export interface DescribedSchema {
  readonly "~standard": {
    readonly validate: (value: unknown) => unknown;
    readonly jsonSchema: {
      readonly input: (options: { readonly target: "draft-2020-12" }) => Record<string, unknown>;
    };
    readonly types?: { readonly input: object; readonly output: unknown } | undefined;
  };
}

/** Plain JSON Schema: a tool's input is an object. */
export interface ObjectSchema {
  readonly type: "object";
  readonly [keyword: string]: unknown;
}

type Input = DescribedSchema | ObjectSchema | undefined;

/** What `execute` is given: a schema's value once checked, defaults applied. */
type Checked<I extends Input> = I extends DescribedSchema
  ? NonNullable<I["~standard"]["types"]>["output"]
  : I extends ObjectSchema
    ? // oxlint-disable-next-line typescript/no-explicit-any -- TypeScript can't read plain JSON Schema, and `unknown` would make every field need a cast.
      Record<string, any>
    : Record<never, never>;

export interface Context<Secret extends string> {
  /** The value of each secret the tool lists. */
  readonly secrets: Readonly<Record<Secret, string>>;
  /** Aborts when the call is stopped or takes too long. Pass it on, as in `fetch(url, { signal })`. */
  readonly signal: AbortSignal;
}

export interface Tool<I extends Input, Secret extends string> {
  /** What it does and when to use it. An agent chooses the tool by this. */
  readonly description: string;
  /** What it takes: `z.object({ … })`, or plain JSON Schema of an object. Nothing, unless you say. */
  readonly input?: I;
  /** Whether it changes nothing outside goodbots. Unless you say so, it counts as one that does. */
  readonly readOnly?: boolean;
  /** The names of the secrets it needs, such as `STRIPE_KEY`. */
  readonly secrets?: ReadonlyArray<Secret>;
  /** Runs one call. Return text, a JSON value or nothing. Throw to fail: the agent reads the error's message. */
  readonly execute: (input: Checked<I>, context: Context<Secret>) => unknown;
}

/** Marks what `tool` made, whichever copy of this file made it. */
export const mark = Symbol.for("goodbots/tool");

/** A tool for your agents. Export it as the file's default: the file's name is the tool's. */
export const tool = <I extends Input = undefined, const Secret extends string = never>(
  definition: Tool<I, Secret>,
): Tool<I, Secret> => Object.assign(definition, { [mark]: true });

export { z } from "zod";
