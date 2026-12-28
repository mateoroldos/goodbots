import type { Policy, RuledBy, Ruling, ToolRule } from "@goodbots/domain/rule";
import { Context, Effect, Layer, Option, Predicate, Record, Schema, Stream } from "effect";
import type { AiError, Prompt, Tool, Toolkit } from "effect/ai";
import { LanguageModel, Response } from "effect/ai";
import { ThreadTools } from "../tools/thread-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";
import type { ToolSource } from "../tools/tool-source.ts";
import { Search } from "../web/search.ts";

/** A piece of a step's answer as the model streams it, tool results included. */
export type Part = Response.StreamPart<Record<string, Tool.Any>> & ReadMark & Ruled;

/** Set on a tool's result when outside text may be in it. */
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
  /** Runs one call a step's model made, once, with the thread's tools: one you approved after the step ended. */
  readonly call: (on: ThreadTools.On, call: Call) => Effect.Effect<Answer, AiError.AiError>;
  /**
   * The tools a thread has for an agent, picked as a step picks them, each with its rule under `policy`: also those it
   * never allows, but not the one that reads a long result again.
   */
  readonly tools: (
    policy: Policy,
    listed: ReadonlyArray<ToolSource.Listed>,
  ) => Effect.Effect<ReadonlyArray<ShownTool>>;
}

/** What a step runs on. */
export interface Step extends ThreadTools.On {
  readonly policy: Policy;
  readonly prompt: Prompt.Prompt;
  /** Whether it is the turn's last step. */
  readonly last: boolean;
  /** How many calls of each tool the turn's earlier steps made, by the tool's name. */
  readonly made: Readonly<Record<string, number>>;
  /** Runs before each call that changes something outside goodbots and that `by` lets run without asking. */
  readonly beforeChange: (call: Call, by: RuledBy) => Effect.Effect<void>;
}

/** A tool and its rule, for telling you. A call can still ask for its own reasons, as a page on a new site does. */
export interface ShownTool extends ToolRule {
  readonly name: string;
  /** The service that runs it, when it is one you set up: "Exa". */
  readonly service: string | undefined;
  /** What gives it and what it says of itself, when goodbots didn't write it. */
  readonly source:
    | {
        /** `tools/`, or `linear`. */
        readonly name: string;
        readonly description: string;
        /** `tools/create-invoice.ts`, `linear`. */
        readonly from: string;
      }
    | undefined;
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

/** The mark for what the tool named `name` answered. */
const markOf = (
  { tools }: { readonly tools: Readonly<Record<string, Tool.Any>> },
  name: string,
  answered: Pick<Answer, "result">,
): ReadMark => {
  return Option.exists(Record.get(tools, name), (tool) => ToolRules.holdsOutside(tool, answered))
    ? { readOutside: true }
    : {};
};

/** What a call answers when an earlier one of its step has its id. */
const repeated =
  "This call has the same id as another in its step, so goodbots can't tell them apart. It did not run. Call it again.";

/**
 * `toolkit` for one step, where the first call with an id runs or asks, and any other with that id does neither: a
 * result, an approval and a count go by the id. `distinct` says so to the model.
 */
const oncePerId = <T extends Record<string, Tool.Any>>(
  toolkit: Toolkit.WithHandler<T>,
): Toolkit.WithHandler<Record<string, Tool.Any>> => {
  const taken = new Set<string>();

  return {
    tools: Record.map(toolkit.tools, (tool) => {
      const { needsApproval = false } = tool;

      return tool.setNeedsApproval((params, context) => {
        // Not asked about, it goes to `handle`, which leaves it.
        if (taken.has(context.toolCallId)) {
          return false;
        }

        const asks = Predicate.isFunction(needsApproval)
          ? needsApproval(params, context)
          : needsApproval;

        if (asks === true) {
          taken.add(context.toolCallId);
        }

        return asks;
      });
    }),
    handle: (name, params, id = "", options) => {
      if (taken.has(id)) {
        return Effect.succeed(Stream.empty);
      }

      taken.add(id);

      return toolkit.handle(name, params, id, options);
    },
  };
};

/**
 * Gives each call of a step whose id an earlier one has an id of its own, and the answer that it didn't run. The first
 * one keeps its first answer, or its question to you: when the model is cut off after a repeat, Effect adds that the
 * first was interrupted.
 */
const distinct = () => {
  const seen = new Set<string>();
  const settled = new Set<string>();

  return (part: Part): ReadonlyArray<Part> => {
    if (part.type === "tool-approval-request") {
      settled.add(part.toolCallId);
    }

    if (part.type === "tool-result" && !part.providerExecuted && !part.preliminary) {
      const isFirst = !settled.has(part.id);

      settled.add(part.id);

      return isFirst ? [part] : [];
    }

    if (part.type !== "tool-call" || part.providerExecuted) {
      return [part];
    }

    if (!seen.has(part.id)) {
      seen.add(part.id);

      return [part];
    }

    // Not built from the repeated id, so it can't be one the provider gives a later call.
    const id = `goodbots_repeat_${seen.size}`;

    seen.add(id);

    return [
      { ...part, id },
      Response.makePart("tool-result", {
        id,
        name: part.name,
        providerExecuted: false,
        result: repeated,
        encodedResult: repeated,
        isFailure: true,
        preliminary: false,
      }),
    ];
  };
};

/** What each of a step's calls goes by, besides its policy. */
interface Checks {
  readonly rulings?: ThreadTools.Rulings;
  readonly made?: Step["made"];
  readonly beforeChange?: Step["beforeChange"];
}

/**
 * Rules each call of one step once, by its id, as Effect may ask about a call again. It is the next call of its tool in
 * the turn, after those `made`; `rulings` says, for a tool it names.
 */
const rulingsOf = (policy: Policy, rulings: ThreadTools.Rulings, made: Step["made"]) => {
  const ruled = new Map<string, Ruling>();
  const counts = new Map(Record.toEntries(made));

  return (tool: Tool.Any, { id, name, params }: Call) => {
    const known = ruled.get(id);

    if (known !== undefined) {
      return known;
    }

    const nth = (counts.get(name) ?? 0) + 1;

    const ruling = Option.match(Record.get(rulings, name), {
      onNone: () => ToolRules.ruleOf(tool, policy, nth),
      onSome: (rulingOf) => rulingOf(params),
    });

    counts.set(name, nth);
    ruled.set(id, ruling);

    return ruling;
  };
};

/**
 * `toolkit`, whose calls that change something outside goodbots each go by `rulingOf`, and run `beforeChange` first
 * when they run.
 */
const guarded = <T extends Record<string, Tool.Any>>(
  toolkit: Toolkit.WithHandler<T>,
  rulingOf: (tool: Tool.Any, call: Call) => Ruling,
  beforeChange: Step["beforeChange"],
): Toolkit.WithHandler<Record<string, Tool.Any>> => ({
  tools: Record.map(toolkit.tools, (tool, name) =>
    ToolRules.changesOutside(tool)
      ? tool.setNeedsApproval(
          (params, { toolCallId }) =>
            rulingOf(tool, { id: toolCallId, name, params }).rule !== "allow",
        )
      : tool,
  ),
  handle: (name, params, id = "", options) => {
    const tool = toolkit.tools[name];
    const call = { id, name, params };
    const run = toolkit.handle(name, params, id, options);

    if (tool === undefined || !ToolRules.changesOutside(tool)) {
      return run;
    }

    const { rule, by } = rulingOf(tool, call);

    // Effect hands over a call whose params it can't read without asking, for the handler to refuse: it never runs.
    return rule === "allow" ? Effect.andThen(beforeChange(call, by), run) : run;
  },
});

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
    { rulings = {}, made = {}, beforeChange = () => Effect.void }: Checks = {},
  ) =>
  (prompt: Prompt.Prompt, last: boolean) => {
    const rulingOf = rulingsOf(policy, rulings, made);

    return LanguageModel.streamText({
      prompt,
      toolkit: oncePerId(guarded(toolkit, rulingOf, beforeChange)),
      // SAFETY: the names are those of the toolkit's own tools.
      toolChoice: {
        oneOf: ToolRules.offered(toolkit.tools, policy) as ReadonlyArray<T[keyof T]["name"]>,
      },
      disableToolCallResolution: last,
    }).pipe(
      Stream.map((part): Part => {
        if (part.type === "tool-call") {
          return Option.match(Record.get(toolkit.tools, part.name), {
            onNone: () => part,
            onSome: (tool) => ({ ...part, ruling: rulingOf(tool, part) }),
          });
        }

        return part.type === "tool-result"
          ? { ...part, ...markOf(toolkit, part.name, { result: part.encodedResult }) }
          : part;
      }),
      Stream.map(distinct()),
      Stream.flattenIterable,
    );
  };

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
        ...markOf(toolkit, name, { result: encodedResult }),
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
      tools: tools.shown,
      stream: ({ policy, prompt, last, made, beforeChange, ...on }) =>
        Stream.unwrap(
          Effect.map(tools.offer(on, policy), ({ toolkit, policy: allowed, rulings }) =>
            streamWith(toolkit, allowed, { rulings, made, beforeChange })(prompt, last),
          ),
        ),
      call: (on, call) =>
        Effect.flatMap(tools.forCall(on, call), (toolkit) => callWith(toolkit)(call)),
    });
  }),
);

export * as Steps from "./steps.ts";
