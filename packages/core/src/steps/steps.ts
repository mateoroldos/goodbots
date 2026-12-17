import type { Rules } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import { Context, Effect, Layer, Schema, Stream } from "effect";
import type { AiError, Prompt, Response, Tool, Toolkit } from "effect/ai";
import { LanguageModel } from "effect/ai";
import type { Projects } from "../projects/projects.ts";
import { ProjectTools } from "../tools/project-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";

/** A piece of a step's answer as the model streams it, tool results included. */
export type Part = Response.StreamPart<Record<string, Tool.Any>>;

/**
 * One step of a turn: one model call, with the tools the thread's agent may use. Picking the tools and calling the
 * model happen together here, as a toolkit's type is invariant: the call must see each toolkit's own type.
 */
export interface Interface {
  /**
   * Streams the model's answer, offering the thread's tools and running each one it calls, except on the turn's
   * last step: its calls come back without results. A call the agent's `rules` don't allow outright doesn't run
   * either: it comes back with an approval request. A tool they never allow isn't offered.
   */
  readonly stream: (
    thread: Thread,
    rules: Rules | undefined,
    prompt: Prompt.Prompt,
    last: boolean,
  ) => Stream.Stream<Part, AiError.AiError, LanguageModel.LanguageModel>;
  /** Runs one call a step's model made, once, with the thread's tools: one you approved after the step ended. */
  readonly call: (thread: Thread, call: Call) => Effect.Effect<Answer, AiError.AiError>;
}

/** A tool call as a step's message stores it. */
export interface Call {
  readonly id: string;
  readonly name: string;
  readonly params: unknown;
}

/** A call's final result, encoded as the model reads it. */
export interface Answer {
  readonly isFailure: boolean;
  readonly result: unknown;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Steps") {}

/**
 * One step with `toolkit`'s tools, as an agent with `rules` may use them. A tool it never may stays in the toolkit,
 * hidden from the model: a call to it anyway never runs. It comes back for the turn to refuse, unless the model's
 * adapter fails the step first, as Anthropic's and OpenAI's do for a tool they weren't given.
 *
 * Declare each tool with `failureMode: "return"`: its failures, bad parameters included, then go back to the model to
 * read, and the turn goes on.
 */
export const streamWith =
  <T extends Record<string, Tool.Any>>(toolkit: Toolkit.WithHandler<T>, rules: Rules | undefined) =>
  (prompt: Prompt.Prompt, last: boolean) =>
    LanguageModel.streamText({
      prompt,
      toolkit,
      // SAFETY: the names are those of the toolkit's own tools.
      toolChoice: {
        oneOf: ToolRules.offered(toolkit.tools, rules) as ReadonlyArray<T[keyof T]["name"]>,
      },
      disableToolCallResolution: last,
    });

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
      Effect.map(({ isFailure, encodedResult }) => ({ isFailure, result: encodedResult })),
      Effect.catchTag("NoSuchElementError", () => Effect.die("The tool gave no final result")),
    );

/** The thread's agent gets goodbots' project tools when the thread is in a project, and no tools otherwise. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const services = yield* Effect.context<Projects.Service>();

    return Service.of({
      stream: (thread, rules, prompt, last) =>
        thread.projectId === undefined
          ? LanguageModel.streamText({ prompt })
          : Stream.unwrap(
              Effect.map(
                Effect.provide(
                  ProjectTools.forProject(thread.projectId, thread.agentId, rules),
                  services,
                ),
                (ready) => streamWith(ready, rules)(prompt, last),
              ),
            ),
      call: (thread, call) =>
        thread.projectId === undefined
          ? Effect.die("A thread outside a project has no tools to call")
          : Effect.provide(
              ProjectTools.forProject(thread.projectId, thread.agentId, undefined),
              services,
            ).pipe(Effect.flatMap((ready) => callWith(ready)(call))),
    });
  }),
);

export * as Steps from "./steps.ts";
