import type { ToolCallPart } from "@goodbots/domain/message";
import type { Policy, Ruling } from "@goodbots/domain/rule";
import type { Thread } from "@goodbots/domain/thread";
import type { TurnId } from "@goodbots/domain/turn";
import type { Context, Schema } from "effect";
import { Array, DateTime, Effect, Layer, Option, Record } from "effect";
import type { Tool } from "effect/ai";
import { Toolkit } from "effect/ai";
import type { SecureRandom } from "effect/crypto/SecureRandom";
import type { Memories } from "../memory/memories.ts";
import type { Projects } from "../projects/projects.ts";
import type { ThreadStore } from "../threads/thread-store.ts";
import { Held } from "../web/held.ts";
import type { Search } from "../web/search.ts";
import type { Web } from "../web/web.ts";
import { MemoryTools } from "./memory-tools.ts";
import { ProjectTools } from "./project-tools.ts";
import { ResultTools } from "./result-tools.ts";
import { ToolRules } from "./tool-rules.ts";
import { WebTools } from "./web-tools.ts";

/** The rule of one call of a tool, from its params, for a tool whose rule depends on them. */
export type Rulings = Readonly<Record<string, (params: ToolCallPart["params"]) => Ruling>>;

/** `policy`, hiding the reader too when it hides every tool in `toolkits`: only they give results to read again. */
const reading = (policy: Policy, toolkits: ReadonlyArray<Toolkit.Any>): Policy =>
  Array.some(toolkits, ({ tools }) =>
    Array.isReadonlyArrayNonEmpty(ToolRules.offered(tools, policy)),
  )
    ? policy
    : { ...policy, rules: { ...policy.rules, [ResultTools.ReadResult.name]: "never" } };

/** What the tools' handlers need. */
export type Services =
  | Projects.Service
  | Memories.Service
  | ThreadStore.Service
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
 * A thread's tools besides the reader: its project's when it is in one, the memory tools, the page tool, and the
 * search when one is set up. The page tool reads the addresses the thread holds, `held`.
 */
const others = (
  inProject: boolean,
  policy: Policy,
  searcher: Option.Option<Search.Interface>,
  year: number,
  held: Held.Addresses,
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
  kit(MemoryTools.toolkit(policy), MemoryTools.handlers),
  ...Array.map(Option.toArray(searcher), (service) =>
    kit(WebTools.toolkit(policy, year), () => WebTools.handlers(service, year), {
      service: service.name,
    }),
  ),
  kit(WebTools.fetchToolkit(policy, held), () => WebTools.fetchHandlers(held), {
    rulings: { [WebTools.WebFetch.name]: WebTools.fetchRuling(policy, held) },
  }),
];

/** Offers the search without running one. */
const anySearch: Search.Interface = { name: "", search: () => Effect.succeed([]) };

const noRules: Policy = { rules: undefined, install: {}, readOutside: false, webMark: true };

/** The name of every tool a thread can have, whatever this install sets up. A rule for any other does nothing. */
export const allNames: ReadonlySet<string> = new Set([
  ResultTools.ReadResult.name,
  ...Array.flatMap(
    others(true, noRules, Option.some(anySearch), 1970, Held.nothing),
    ({ toolkit }) => Record.keys(toolkit.tools),
  ),
]);

/**
 * A thread's tools, run with `services` and searching with `searcher`. Every thread's tools come from one list:
 * goodbots' project tools when the thread is in a project, the memory tools, the web tools that are set up, and with any tool at all,
 * the one that reads long results again, from the first step, as a tool added later would cost the provider's cache.
 * A thread whose list is empty sends no tools, so a model that takes no tools still holds it.
 */
export const make = (
  services: Context.Context<Services>,
  searcher: Option.Option<Search.Interface>,
) => {
  /** The year the web tools tell the model it is. */
  const thisYear = Effect.map(DateTime.now, DateTime.getPartUtc("year"));

  /** The kits of a thread, in a project or not, under `policy`, and that policy with the reader's rule. */
  const kitsOf = (inProject: boolean, policy: Policy, year: number, held: Held.Addresses) => {
    const list = others(inProject, policy, searcher, year, held);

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
    turnId: TurnId,
  ) => {
    const { all, allowed } = kitsOf(thread.projectId !== undefined, policy, year, held);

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

  /** What those kits offer, but for the reader: it comes with the others, and does nothing you would name. */
  const namesOf = (inProject: boolean, policy: Policy, year: number) => {
    const { list, allowed } = kitsOf(inProject, policy, year, Held.nothing);

    return Array.flatMap(list, ({ toolkit, service }) =>
      Array.map(ToolRules.offered(toolkit.tools, allowed), (name) => ({ name, service })),
    );
  };

  return {
    /**
     * The thread's tools as its agent may use them under `policy`, that policy with the reader's rule, and the rules
     * of single calls.
     */
    offer: (thread: Thread, policy: Policy, held: Held.Addresses, turnId: TurnId) =>
      Effect.gen(function* () {
        const { ready, allowed, rulings } = toolsOf(thread, policy, yield* thisYear, held, turnId);

        return { toolkit: yield* ready, policy: allowed, rulings };
      }),
    /** The thread's tools for running `call`, which you approved: no rule holds it back, and it holds its address. */
    forCall: (
      thread: Thread,
      call: Pick<ToolCallPart, "name" | "params">,
      held: Held.Addresses,
      turnId: TurnId,
    ) =>
      Effect.gen(function* () {
        const unruled = { rules: undefined, install: {}, readOutside: false, webMark: true };

        return yield* toolsOf(
          thread,
          unruled,
          yield* thisYear,
          WebTools.approving(held, call),
          turnId,
        ).ready;
      }),
    /** What a thread offers an agent under `policy`, but for the reader, and whether only in a project. */
    names: (policy: Policy) =>
      Effect.map(thisYear, (year) => {
        const anywhere = new Set(Array.map(namesOf(false, policy, year), ({ name }) => name));

        return Array.map(namesOf(true, policy, year), (tool) => ({
          ...tool,
          inProjectsOnly: !anywhere.has(tool.name),
        }));
      }),
  };
};

export * as ThreadTools from "./thread-tools.ts";
