import type { ProjectId } from "@goodbots/domain/project";
import type { Policy, RuledBy } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import { Array, Context, Effect, Layer, Schema, Stream } from "effect";
import type { AiError, Prompt, Response, Tool } from "effect/ai";
import { LanguageModel, Toolkit } from "effect/ai";
import type { Projects } from "../projects/projects.ts";
import type { ThreadStore } from "../threads/thread-store.ts";
import { ProjectTools } from "../tools/project-tools.ts";
import { ResultTools } from "../tools/result-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";

/** A piece of a step's answer as the model streams it, tool results included. */
export type Part = Response.StreamPart<Record<string, Tool.Any>> & ReadMark & Ruled;

/** Set on a tool's result when the tool read outside goodbots. */
interface ReadMark {
  readonly readOutside?: true;
}

/** Set on a call to one of the step's tools: what decided whether it runs, asks or is refused. */
interface Ruled {
  readonly ruledBy?: RuledBy;
}

/**
 * One step of a turn: one model call, with the tools the thread's agent may use. Picking the tools and calling the
 * model happen together here, as a toolkit's type is invariant: the call must see each toolkit's own type.
 */
export interface Interface {
  /**
   * Streams the model's answer, offering the thread's tools and running each one it calls, except on the turn's
   * last step: its calls come back without results. A call `policy` doesn't allow outright doesn't run
   * either: it comes back with an approval request. A tool its rules never allow isn't offered.
   */
  readonly stream: (
    thread: Thread,
    policy: Policy,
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

/** What decided the rule of the tool named `name` under `policy`. */
const ruledBy = (
  { tools }: { readonly tools: Readonly<Record<string, Tool.Any>> },
  name: string,
  policy: Policy,
): Ruled => {
  const tool = tools[name];

  return tool === undefined ? {} : { ruledBy: ToolRules.ruleOf(tool, policy).by };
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
  <T extends Record<string, Tool.Any>>(toolkit: Toolkit.WithHandler<T>, policy: Policy) =>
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
          return { ...part, ...ruledBy(toolkit, part.name, policy) };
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

/** `policy`, hiding the reader too when it hides every tool there is to read results of. */
const reading = (policy: Policy): Policy =>
  Array.isReadonlyArrayNonEmpty(ToolRules.offered(ProjectTools.toolkit(policy).tools, policy))
    ? policy
    : { ...policy, rules: { ...policy.rules, [ResultTools.ReadResult.name]: "never" } };

/**
 * The thread's agent gets goodbots' project tools when the thread is in a project, and no tools otherwise. With them
 * comes the tool that reads long results again, as only a thread with some other tool has results to read: from the
 * first step, as a tool added later would cost the provider's cache. A thread without tools sends none, so a model
 * that takes no tools still holds it.
 */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const services = yield* Effect.context<Projects.Service | ThreadStore.Service>();

    const inProject = (projectId: ProjectId, { id, agentId }: Thread, policy: Policy) =>
      Toolkit.merge(ResultTools.toolkit(policy), ProjectTools.toolkit(policy)).pipe(
        Effect.provide([ResultTools.handlers(id), ProjectTools.handlers(projectId, agentId)]),
        Effect.provide(services),
      );

    return Service.of({
      stream: (thread, policy, prompt, last) => {
        if (thread.projectId === undefined) {
          return LanguageModel.streamText({ prompt });
        }

        const allowed = reading(policy);

        return Stream.unwrap(
          Effect.map(inProject(thread.projectId, thread, allowed), (ready) =>
            streamWith(ready, allowed)(prompt, last),
          ),
        );
      },
      call: (thread, call) =>
        thread.projectId === undefined
          ? Effect.die("A thread outside a project has no tools to call")
          : Effect.flatMap(
              inProject(thread.projectId, thread, {
                rules: undefined,
                install: {},
                readOutside: false,
              }),
              (ready) => callWith(ready)(call),
            ),
    });
  }),
);

export * as Steps from "./steps.ts";
