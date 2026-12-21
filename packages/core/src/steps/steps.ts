import type { Policy, RuledBy, Ruling } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import { Array, Context, DateTime, Effect, Layer, Option, Record, Schema, Stream } from "effect";
import type { AiError, Prompt, Response, Tool } from "effect/ai";
import { LanguageModel, Toolkit } from "effect/ai";
import type { SecureRandom } from "effect/crypto/SecureRandom";
import type { Projects } from "../projects/projects.ts";
import type { ThreadStore } from "../threads/thread-store.ts";
import { ProjectTools } from "../tools/project-tools.ts";
import { ResultTools } from "../tools/result-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";
import { WebTools } from "../tools/web-tools.ts";
import { Held } from "../web/held.ts";
import { Search } from "../web/search.ts";
import type { Web } from "../web/web.ts";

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
 * model happen together here, as the tools a model is offered are the tools its calls run with.
 */
export interface Interface {
  /**
   * Streams the model's answer, offering the thread's tools and running each one it calls, except on the turn's
   * last step: its calls come back without results. A call `policy` doesn't allow outright doesn't run
   * either: it comes back with an approval request. A tool its rules never allow isn't offered. `held` is the
   * addresses the thread holds, as `Held.of` gives them: WebFetch reads those on its own, and asks for any other.
   */
  readonly stream: (
    thread: Thread,
    policy: Policy,
    prompt: Prompt.Prompt,
    last: boolean,
    held: Held.Addresses,
  ) => Stream.Stream<Part, AiError.AiError, LanguageModel.LanguageModel>;
  /**
   * Runs one call a step's model made, once, with the thread's tools: one you approved after the step ended. `held`
   * is as for `stream`.
   */
  readonly call: (
    thread: Thread,
    call: Call,
    held: Held.Addresses,
  ) => Effect.Effect<Answer, AiError.AiError>;
  /**
   * The tools a thread offers an agent under `policy`, picked as a step picks them, without the one that reads a
   * long result again.
   */
  readonly offered: (policy: Policy) => Effect.Effect<ReadonlyArray<Offered>>;
}

/** A tool an agent can use, for telling you. */
export interface Offered {
  readonly name: string;
  /** The service that runs it, when it is one you set up: "Exa". */
  readonly service: string | undefined;
  /** Whether only a thread in a project offers it. */
  readonly inProjectsOnly: boolean;
}

/** The rule of one call of a tool, from its params, for a tool whose rule depends on them. */
type Rulings = Readonly<Record<string, (params: Call["params"]) => Ruling>>;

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

/** What decided the rule of a call of the tool named `name` under `policy`: `rulings` says, for a tool it names. */
const ruledBy = (
  { tools }: { readonly tools: Readonly<Record<string, Tool.Any>> },
  { name, params }: Pick<Call, "name" | "params">,
  policy: Policy,
  rulings: Rulings,
): Ruled => {
  const tool = tools[name];

  if (tool === undefined) {
    return {};
  }

  return { ruledBy: (rulings[name]?.(params) ?? ToolRules.ruleOf(tool, policy)).by };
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
    rulings: Rulings = {},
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
          return { ...part, ...ruledBy(toolkit, part, policy, rulings) };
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

/** `policy`, hiding the reader too when it hides every tool in `toolkits`: only they give results to read again. */
const reading = (policy: Policy, toolkits: ReadonlyArray<Toolkit.Any>): Policy =>
  Array.some(toolkits, ({ tools }) =>
    Array.isReadonlyArrayNonEmpty(ToolRules.offered(tools, policy)),
  )
    ? policy
    : { ...policy, rules: { ...policy.rules, [ResultTools.ReadResult.name]: "never" } };

type Services = Projects.Service | ThreadStore.Service | Web.Service | SecureRandom;

/** Any of goodbots' tools: its schemas and its handler need nothing more than the kit's handlers give. */
type Own = Tool.Tool<
  string,
  {
    readonly parameters: Schema.Codec<unknown, unknown>;
    readonly success: Schema.Codec<unknown, unknown>;
    readonly failure: Schema.Codec<unknown, unknown>;
    readonly failureMode: Tool.FailureMode;
  }
>;

/** A toolkit and what runs its tools. Build one with `kit`, which checks that the handlers are the toolkit's. */
interface Kit {
  readonly toolkit: Toolkit.Any;
  readonly handlers: (thread: Thread) => Layer.Layer<never, never, Services>;
  readonly service: string | undefined;
  readonly rulings: Rulings;
}

/** Pairs them while their types still say the handlers are this toolkit's: a list of kits forgets which is whose. */
const kit = <T extends Record<string, Own>>(
  toolkit: Toolkit.Toolkit<T>,
  handlers: (thread: Thread) => Layer.Layer<Tool.HandlersFor<T>, never, Services>,
  { service, rulings = {} }: { readonly service?: string; readonly rulings?: Rulings } = {},
): Kit => ({ toolkit, handlers, service, rulings });

/**
 * A thread's tools besides the reader: its project's when it is in one, the page tool, and the search when one is set
 * up. The page tool reads the addresses the thread holds, `held`, and any other only in a call you `approved`.
 */
const others = (
  inProject: boolean,
  policy: Policy,
  searcher: Option.Option<Search.Interface>,
  year: number,
  held: Held.Addresses,
  approved: boolean,
): ReadonlyArray<Kit> => [
  ...(inProject
    ? [
        kit(ProjectTools.toolkit(policy), ({ projectId, agentId }) =>
          // Only a thread in a project gets this kit.
          Layer.unwrap(
            Effect.map(Effect.orDie(Effect.fromNullishOr(projectId)), (id) =>
              ProjectTools.handlers(id, agentId),
            ),
          ),
        ),
      ]
    : []),
  ...Array.map(Option.toArray(searcher), (service) =>
    kit(WebTools.toolkit(policy, year), () => WebTools.handlers(service, year), {
      service: service.name,
    }),
  ),
  kit(WebTools.fetchToolkit(policy, held), () => WebTools.fetchHandlers(held, approved), {
    rulings: { [WebTools.WebFetch.name]: WebTools.fetchRuling(policy, held) },
  }),
];

/**
 * Every thread's tools come from one list: goodbots' project tools when the thread is in a project, the web tools
 * that are set up, and with any tool at all, the one that reads long results again, from the first step, as a tool
 * added later would cost the provider's cache. A thread whose list is empty sends no tools, so a model that takes no
 * tools still holds it.
 */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const services = yield* Effect.context<Services>();
    const searcher = yield* Search.Service;

    /** The year the web tools tell the model it is. */
    const thisYear = Effect.map(DateTime.now, DateTime.getPartUtc("year"));

    /** The kits of a thread, in a project or not, under `policy`, and that policy with the reader's rule. */
    const kitsOf = (
      inProject: boolean,
      policy: Policy,
      year: number,
      held: Held.Addresses,
      approved: boolean,
    ) => {
      const list = others(inProject, policy, searcher, year, held, approved);

      const allowed = reading(
        policy,
        Array.map(list, ({ toolkit }) => toolkit),
      );

      const all = Array.isReadonlyArrayNonEmpty(list)
        ? [kit(ResultTools.toolkit(allowed), ({ id }) => ResultTools.handlers(id)), ...list]
        : list;

      return { all, allowed, list };
    };

    /** The thread's tools as its agent may use them under `policy`, and that policy with the reader's rule. */
    const toolsOf = (
      thread: Thread,
      policy: Policy,
      year: number,
      held: Held.Addresses,
      approved: boolean,
    ) => {
      const { all, allowed } = kitsOf(thread.projectId !== undefined, policy, year, held, approved);

      const rulings: Rulings = Record.fromEntries(
        Array.flatMap(all, (kit) => Record.toEntries(kit.rulings)),
      );

      // SAFETY: `kit` took each toolkit with its own handlers, so the merged toolkit finds every one it asks for.
      const ready = Toolkit.merge(...Array.map(all, ({ toolkit }) => toolkit)).pipe(
        Effect.provide(
          Layer.mergeAll(Layer.empty, ...Array.map(all, ({ handlers }) => handlers(thread))),
        ),
        Effect.provide(services),
      ) as Effect.Effect<Toolkit.WithHandler<Record<string, Own>>>;

      return { ready, allowed, rulings };
    };

    /** What those kits offer, but for the reader: it comes with the others, and does nothing you would name. */
    const namesOf = (inProject: boolean, policy: Policy, year: number) => {
      const { list, allowed } = kitsOf(inProject, policy, year, Held.nothing, false);

      return Array.flatMap(list, ({ toolkit, service }) =>
        Array.map(ToolRules.offered(toolkit.tools, allowed), (name) => ({ name, service })),
      );
    };

    return Service.of({
      offered: (policy) =>
        Effect.map(thisYear, (year) => {
          const anywhere = new Set(Array.map(namesOf(false, policy, year), ({ name }) => name));

          return Array.map(namesOf(true, policy, year), (tool) => ({
            ...tool,
            inProjectsOnly: !anywhere.has(tool.name),
          }));
        }),
      stream: (thread, policy, prompt, last, held) =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { ready, allowed, rulings } = toolsOf(
              thread,
              policy,
              yield* thisYear,
              held,
              false,
            );

            return streamWith(yield* ready, allowed, rulings)(prompt, last);
          }),
        ),
      call: (thread, call, held) =>
        Effect.gen(function* () {
          const unruled = { rules: undefined, install: {}, readOutside: false };

          return yield* callWith(
            yield* toolsOf(thread, unruled, yield* thisYear, held, true).ready,
          )(call);
        }),
    });
  }),
);

export * as Steps from "./steps.ts";
