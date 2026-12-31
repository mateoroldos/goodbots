import type { ToolCallPart } from "@goodbots/domain/message";
import type { Policy, Ruling } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import type { Context, Schema } from "effect";
import { Array, DateTime, Effect, Layer, Option, Record } from "effect";
import type { Tool } from "effect/ai";
import { Toolkit } from "effect/ai";
import type { SecureRandom } from "effect/crypto/SecureRandom";
import type { Agents } from "../agents/agents.ts";
import type { FileStore } from "../files/file-store.ts";
import type { Memories } from "../memory/memories.ts";
import type { Links } from "../projects/links.ts";
import type { Projects } from "../projects/projects.ts";
import type { Tasks } from "../projects/tasks.ts";
import type { Schedules } from "../schedules/schedules.ts";
import type { ThreadStore } from "../threads/thread-store.ts";
import type { History } from "../versions/history.ts";
import type { Versions } from "../versions/versions.ts";
import { Held } from "../web/held.ts";
import type { Search } from "../web/search.ts";
import type { Web } from "../web/web.ts";
import { BoardTools } from "./board-tools.ts";
import { InstructionTools } from "./instruction-tools.ts";
import { MemoryTools } from "./memory-tools.ts";
import { ProjectTools } from "./project-tools.ts";
import { ResultTools } from "./result-tools.ts";
import { ScheduleTools } from "./schedule-tools.ts";
import { ToolRules } from "./tool-rules.ts";
import { ToolSource } from "./tool-source.ts";
import { WebTools } from "./web-tools.ts";

/** The rule of one call of a tool, from its params, for a tool whose rule depends on them. */
export type Rulings = Readonly<Record<string, (params: ToolCallPart["params"]) => Ruling>>;

/** `policy`, hiding the readers too when it hides every tool in `toolkits`: an agent given none may run on a model that takes none. */
const reading = (policy: Policy, toolkits: ReadonlyArray<Toolkit.Any>): Policy =>
  Array.some(toolkits, ({ tools }) =>
    Array.isReadonlyArrayNonEmpty(ToolRules.offered(tools, policy)),
  )
    ? policy
    : {
        ...policy,
        rules: {
          ...policy.rules,
          [ResultTools.ReadResult.name]: "never",
          [ResultTools.ReadFile.name]: "never",
        },
      };

/** What a step's tools run on. */
export interface On {
  readonly thread: Thread;
  /** The turn the step is in, which a memory it makes names as its source. */
  readonly turnId: TurnId;
  /** When the agent made the call that runs, for one you approved after its step ended. */
  readonly askedAt?: DateTime.Utc;
  /**
   * The addresses the thread holds, as `Held.of` gives them: WebFetch reads those on its own, and asks for any other.
   */
  readonly held: Held.Addresses;
  /** The tools from outside goodbots, as the turn read them. */
  readonly listed: ReadonlyArray<ToolSource.Listed>;
  /** Whether the thread holds a file with text. */
  readonly hasText: boolean;
  /** Whether you wrote of instructions in the thread, as `InstructionTools.isAsked` tells. */
  readonly ofInstructions: boolean;
  /** What the turn makes schedules with. None in a run of one, so no schedule makes another with nobody watching. */
  readonly scheduling: Option.Option<ScheduleTools.Scheduling>;
}

/** What the tools' handlers need. */
export type Services =
  | Projects.Service
  | Links.Service
  | Tasks.Service
  | Memories.Service
  | Schedules.Service
  | ThreadStore.Service
  | Agents.Service
  | History.Service
  | Versions.Service
  | FileStore.Service
  | Web.Service
  | SecureRandom;

/** Any of goodbots' tools: its schemas and its handler need nothing more than the kit's handlers give. */
export type Own = Tool.Tool<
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
  readonly handlers: (thread: Thread, turnId: TurnId) => Layer.Layer<never, never, Services>;
  readonly service: string | undefined;
  readonly rulings: Rulings;
}

/** Pairs them while their types still say the handlers are this toolkit's: a list of kits forgets which is whose. */
const kit = <T extends Record<string, Own>>(
  toolkit: Toolkit.Toolkit<T>,
  handlers: (thread: Thread, turnId: TurnId) => Layer.Layer<Tool.HandlersFor<T>, never, Services>,
  { service, rulings = {} }: { readonly service?: string; readonly rulings?: Rulings } = {},
): Kit => ({ toolkit, handlers, service, rulings });

/**
 * A thread's tools besides the reader: its project's when it is in one, the memory tools, the one for its agent's
 * instructions once you wrote of them, those for schedules in a turn that has `scheduling`, the page tool, the search
 * when one is set up, and those `listed` from outside goodbots.
 * The page tool reads the addresses the thread holds, `held`.
 */
const others = (
  inProject: boolean,
  policy: Policy,
  searcher: Option.Option<Search.Interface>,
  year: number,
  {
    held,
    listed,
    scheduling,
    ofInstructions,
    askedAt,
  }: Pick<On, "held" | "listed" | "scheduling" | "ofInstructions" | "askedAt">,
): ReadonlyArray<Kit> => [
  ...(inProject
    ? [
        kit(ProjectTools.toolkit(policy), (thread, turnId) =>
          // Only a thread in a project gets this kit.
          Layer.unwrap(
            Effect.map(Effect.orDie(Effect.fromNullishOr(thread.projectId)), (id) =>
              ProjectTools.handlers(id, thread, turnId, askedAt),
            ),
          ),
        ),
        kit(BoardTools.toolkit(policy), (thread, turnId) =>
          Layer.unwrap(
            Effect.map(Effect.orDie(Effect.fromNullishOr(thread.projectId)), (id) =>
              BoardTools.handlers(id, thread, turnId),
            ),
          ),
        ),
      ]
    : []),
  kit(MemoryTools.toolkit(policy), MemoryTools.handlers),
  ...(ofInstructions ? [kit(InstructionTools.toolkit(policy), InstructionTools.handlers)] : []),
  ...Array.map(Option.toArray(scheduling), (given) =>
    kit(ScheduleTools.toolkit(policy), (thread, turnId) =>
      ScheduleTools.handlers(given, held, thread, turnId),
    ),
  ),
  ...Array.map(Option.toArray(searcher), (service) =>
    kit(WebTools.toolkit(policy, year), () => WebTools.handlers(service, year), {
      service: service.name,
    }),
  ),
  kit(WebTools.fetchToolkit(policy, held), () => WebTools.fetchHandlers(held), {
    rulings: { [WebTools.WebFetch.name]: WebTools.fetchRuling(policy, held) },
  }),
  ...Array.map(listed, (given) =>
    kit(ToolSource.toolkit(given.tools, policy), () => ToolSource.handlers(given)),
  ),
];

/** Offers the search without running one. */
const anySearch: Search.Interface = { name: "", search: () => Effect.succeed([]) };

/** Every tool there can be, for telling you: nothing runs on it. */
const anyTurn = {
  held: Held.nothing,
  listed: [],
  scheduling: Option.some({ zone: Option.none() }),
  ofInstructions: true,
} satisfies Pick<On, "held" | "listed" | "scheduling" | "ofInstructions">;

const noRules: Policy = { rules: undefined, install: {}, outside: false };

/** The name of every tool of goodbots' own, whatever this install sets up. */
export const allNames: ReadonlySet<string> = new Set([
  ResultTools.ReadResult.name,
  ResultTools.ReadFile.name,
  ...Array.flatMap(others(true, noRules, Option.some(anySearch), 1970, anyTurn), ({ toolkit }) =>
    Record.keys(toolkit.tools),
  ),
]);

/**
 * A thread's tools, run with `services` and searching with `searcher`. Every thread's tools come from one list:
 * goodbots' project tools when the thread is in a project, the memory tools, those for schedules, the web tools that are set up, those the
 * turn listed from outside goodbots, and with any tool at all, the one that reads long results again, from the first step, as a tool added later would cost the provider's cache. The one that reads files comes with the first that has text, as few threads have any.
 * A thread whose list is empty sends no tools, so a model that takes no tools still holds it.
 */
export const make = (
  services: Context.Context<Services>,
  searcher: Option.Option<Search.Interface>,
) => {
  /** The year the web tools tell the model it is. */
  const thisYear = Effect.map(DateTime.now, DateTime.getPartUtc("year"));

  /** The kits of a thread, in a project or not, under `policy`, and that policy with the reader's rule. */
  const kitsOf = (
    inProject: boolean,
    policy: Policy,
    year: number,
    on: Pick<On, "held" | "listed" | "scheduling" | "hasText" | "ofInstructions" | "askedAt">,
  ) => {
    const list = others(inProject, policy, searcher, year, on);

    const allowed = reading(
      policy,
      Array.map(list, ({ toolkit }) => toolkit),
    );

    const all = Array.isReadonlyArrayNonEmpty(list)
      ? [
          kit(ResultTools.toolkit(allowed), ({ id }) => ResultTools.handlers(id)),
          ...(on.hasText
            ? [kit(ResultTools.fileToolkit(allowed), ({ id }) => ResultTools.fileHandlers(id))]
            : []),
          ...list,
        ]
      : list;

    return { all, allowed };
  };

  /** The thread's tools as its agent may use them under `policy`, and that policy with the reader's rule. */
  const toolsOf = (on: On, policy: Policy, year: number) => {
    const { thread, turnId } = on;
    const { all, allowed } = kitsOf(thread.projectId !== undefined, policy, year, on);

    const rulings: Rulings = Record.fromEntries(
      Array.flatMap(all, (kit) => Record.toEntries(kit.rulings)),
    );

    // SAFETY: `kit` took each toolkit with its own handlers, so the merged toolkit finds every one it asks for.
    const ready = Toolkit.merge(...Array.map(all, ({ toolkit }) => toolkit)).pipe(
      Effect.provide(
        Layer.mergeAll(Layer.empty, ...Array.map(all, ({ handlers }) => handlers(thread, turnId))),
      ),
      Effect.provide(services),
    ) as Effect.Effect<Toolkit.WithHandler<Record<string, Own>>>;

    return { ready, allowed, rulings };
  };

  return {
    /**
     * The thread's tools as its agent may use them under `policy`, that policy with the reader's rule, and the rules
     * of single calls.
     */
    offer: (on: On, policy: Policy) =>
      Effect.gen(function* () {
        const { ready, allowed, rulings } = toolsOf(on, policy, yield* thisYear);

        return { toolkit: yield* ready, policy: allowed, rulings };
      }),
    /** The thread's tools for running `call`, which you approved: no rule holds it back, and it holds its address. */
    forCall: (on: On, call: Pick<ToolCallPart, "name" | "params">) =>
      Effect.gen(function* () {
        const held = WebTools.approving(on.held, call);

        return yield* toolsOf({ ...on, held }, noRules, yield* thisYear).ready;
      }),
    /**
     * Every tool of a project's thread, which has all there are, with its rule under `policy`. But not the reader: it
     * comes with the others, and does nothing you would name.
     */
    shown: (policy: Policy, listed: ReadonlyArray<ToolSource.Listed>) =>
      Effect.map(thisYear, (year) => {
        const sources = new Map(
          Array.flatMap(listed, ({ source, tools }) =>
            Array.map(tools, ({ name, description, from }) => [
              name,
              { name: source.name, description, from },
            ]),
          ),
        );

        return Array.flatMap(
          others(true, policy, searcher, year, { ...anyTurn, listed }),
          ({ toolkit, service }) =>
            Array.map(ToolRules.ruled(toolkit.tools, policy), (tool) => ({
              ...tool,
              service,
              source: sources.get(tool.name),
            })),
        );
      }),
  };
};

export * as ThreadTools from "./thread-tools.ts";
