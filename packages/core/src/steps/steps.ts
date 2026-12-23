import type { Policy, Rule, Ruling } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import { Context, Effect, Layer, Schema, Stream } from "effect";
import type { AiError, Prompt, Response, Tool, Toolkit } from "effect/ai";
import { LanguageModel } from "effect/ai";
import { ThreadTools } from "../tools/thread-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";
import type { Held } from "../web/held.ts";
import { Search } from "../web/search.ts";

/** A piece of a step's answer as the model streams it, tool results included. */
export type Part = Response.StreamPart<Record<string, Tool.Any>> & ReadMark & Ruled;

/** Set on a tool's result when the tool read outside goodbots. */
interface ReadMark {
  readonly readOutside?: true;
}

/** Set on a call to one of the step's tools: whether it runs, asks or is refused, and what decided that. */
interface Ruled {
  readonly ruling?: Ruling;
}

/**
 * One step of a turn: one model call, with the tools the thread's agent may use. Picking the tools and calling the
 * model happen together here, as the tools a model is offered are the tools its calls run with.
 */
export interface Interface {
  /**
   * Streams the model's answer, offering the thread's tools and running each one it calls, except on the turn's
   * last step: its calls come back without results. A call the policy doesn't allow outright doesn't run
   * either: it comes back with an approval request. A tool its rules never allow isn't offered.
   */
  readonly stream: (
    step: Step,
  ) => Stream.Stream<Part, AiError.AiError, LanguageModel.LanguageModel>;
  /**
   * Runs one call a step's model made, once, with the thread's tools: one you approved after the step ended. `held`
   * and `turnId` are as in `Step`.
   */
  readonly call: (
    thread: Thread,
    call: Call,
    held: Held.Addresses,
    turnId: TurnId,
  ) => Effect.Effect<Answer, AiError.AiError>;
  /**
   * The tools a thread offers an agent under `policy`, picked as a step picks them, without the one that reads a
   * long result again.
   */
  readonly offered: (policy: Policy) => Effect.Effect<ReadonlyArray<Offered>>;
}

/** What a step runs on. */
export interface Step {
  readonly thread: Thread;
  /** The turn the step is in, which a memory it makes names as its source. */
  readonly turnId: TurnId;
  readonly policy: Policy;
  readonly prompt: Prompt.Prompt;
  /** Whether it is the turn's last step. */
  readonly last: boolean;
  /**
   * The addresses the thread holds, as `Held.of` gives them: WebFetch reads those on its own, and asks for any other.
   */
  readonly held: Held.Addresses;
}

/** A tool an agent can use, for telling you. */
export interface Offered {
  readonly name: string;
  /** Whether it runs on its own or asks first. A call can still ask for its own reasons, as a page on a new site does. */
  readonly rule: Exclude<Rule, "never">;
  /** The service that runs it, when it is one you set up: "Exa". */
  readonly service: string | undefined;
  /** Whether only a thread in a project offers it. */
  readonly inProjectsOnly: boolean;
}

/** A tool call as a step's message stores it. */
export interface Call {
  readonly id: string;
  readonly name: string;
  readonly params: unknown;
}

/** A call's final result, encoded as the model reads it. */
export interface Answer extends ReadMark {
  readonly isFailure: boolean;
  readonly result: unknown;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Steps") {}

/** The mark for the results of the tool named `name`. */
const markOf = (
  { tools }: { readonly tools: Readonly<Record<string, Tool.Any>> },
  name: string,
): ReadMark => {
  const tool = tools[name];

  return tool !== undefined && ToolRules.readsOutside(tool) ? { readOutside: true } : {};
};

/** The rule of a call of the tool named `name` under `policy`: `rulings` says, for a tool it names. */
const ruled = (
  { tools }: { readonly tools: Readonly<Record<string, Tool.Any>> },
  { name, params }: Pick<Call, "name" | "params">,
  policy: Policy,
  rulings: ThreadTools.Rulings,
): Ruled => {
  const tool = tools[name];

  if (tool === undefined) {
    return {};
  }

  return { ruling: rulings[name]?.(params) ?? ToolRules.ruleOf(tool, policy) };
};

/**
 * One step with `toolkit`'s tools, as an agent may use them under `policy`. A tool it never may stays in the toolkit,
 * hidden from the model: a call to it anyway never runs. It comes back for the turn to refuse, unless the model's
 * adapter fails the step first, as Anthropic's and OpenAI's do for a tool they weren't given.
 *
 * Declare each tool with `failureMode: "return"`: its failures, bad parameters included, then go back to the model to
 * read, and the turn goes on.
 */
export const streamWith =
  <T extends Record<string, Tool.Any>>(
    toolkit: Toolkit.WithHandler<T>,
    policy: Policy,
    rulings: ThreadTools.Rulings = {},
  ) =>
  (prompt: Prompt.Prompt, last: boolean) =>
    LanguageModel.streamText({
      prompt,
      toolkit,
      // SAFETY: the names are those of the toolkit's own tools.
      toolChoice: {
        oneOf: ToolRules.offered(toolkit.tools, policy) as ReadonlyArray<T[keyof T]["name"]>,
      },
      disableToolCallResolution: last,
    }).pipe(
      Stream.map((part): Part => {
        if (part.type === "tool-call") {
          return { ...part, ...ruled(toolkit, part, policy, rulings) };
        }

        return part.type === "tool-result" ? { ...part, ...markOf(toolkit, part.name) } : part;
      }),
    );

/** A call's params as the model wrote them: JSON, which `handle` decodes with the tool's schema. */
const decodeJson = Schema.decodeUnknownEffect(Schema.Json);

/** One call with `toolkit`'s tools: the handler's final result. */
export const callWith =
  <T extends Record<string, Tool.Any>>(toolkit: Toolkit.WithHandler<T>) =>
  ({ id, name, params }: Call) =>
    decodeJson(params).pipe(
      Effect.orDie,
      // SAFETY: `handle` looks the name up, and answers a name the toolkit lacks with `ToolNotFoundError`.
      Effect.flatMap((json) => toolkit.handle(name as keyof T & string, json, id)),
      Stream.unwrap,
      Stream.filter((result) => !result.preliminary),
      Stream.runLast,
      Effect.flatMap(Effect.fromOption),
      Effect.map(({ isFailure, encodedResult }) => ({
        isFailure,
        result: encodedResult,
        ...markOf(toolkit, name),
      })),
      Effect.catchTag("NoSuchElementError", () => Effect.die("The tool gave no final result")),
    );

/** With the thread's tools, as `ThreadTools` builds them. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const tools = ThreadTools.make(
      yield* Effect.context<ThreadTools.Services>(),
      yield* Search.Service,
    );

    return Service.of({
      offered: tools.names,
      stream: ({ thread, turnId, policy, prompt, last, held }) =>
        Stream.unwrap(
          Effect.map(
            tools.offer(thread, policy, held, turnId),
            ({ toolkit, policy: allowed, rulings }) =>
              streamWith(toolkit, allowed, rulings)(prompt, last),
          ),
        ),
      call: (thread, call, held, turnId) =>
        Effect.flatMap(tools.forCall(thread, call, held, turnId), (toolkit) =>
          callWith(toolkit)(call),
        ),
    });
  }),
);

export * as Steps from "./steps.ts";
