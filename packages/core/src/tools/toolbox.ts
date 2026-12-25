import type { Connection } from "@goodbots/domain/connection";
import { ConnectionState } from "@goodbots/domain/connection";
import type { ToolProblem } from "@goodbots/domain/tool-problem";
import type { Rule } from "@goodbots/domain/rule";
import { ruleFor } from "@goodbots/domain/rule";
import { Array, Context, Data, Effect, Layer, Result } from "effect";
import { Settings } from "../settings/settings.ts";
import { Connections } from "./connections.ts";
import { ThreadTools } from "./thread-tools.ts";
import { ToolSource } from "./tool-source.ts";

/** What a source gives your agents, and what is wrong with it. */
interface Gives {
  readonly tools: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
    /** `tools/send-invoice.ts`, or the connection's name. */
    readonly from: string;
    /** Whether it only reads, as its source says. */
    readonly readOnly: boolean;
    /** The install's rule for it, which an agent's file can change. */
    readonly rule: Rule;
  }>;
  readonly problems: ReadonlyArray<ToolProblem>;
}

/** What gives your agents tools. */
export type Source = Data.TaggedEnum<{
  /** The workspace's `tools/`. */
  YourTools: Gives;
  Connection: Gives & {
    readonly connection: Connection;
    readonly state: ConnectionState;
    /** Whether you signed in to it with your browser, and that lasts. */
    readonly isSignedIn: boolean;
  };
}>;

export const Source = Data.taggedEnum<Source>();

export interface Interface {
  /** Every source as it is now: `tools/`, left out while it is empty, then each connection where the file has it. */
  readonly sources: Effect.Effect<ReadonlyArray<Source>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Toolbox") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const connections = yield* Connections.Service;
    const settings = yield* Settings.Service;
    const sources = yield* ToolSource.Sources;

    return Service.of({
      sources: Effect.gen(function* () {
        const install = yield* settings.current;

        const states = yield* connections.states(install.connections);

        // Not waited for: what you read says that goodbots is connecting, and `follow` tells when it has tried.
        const connecting = new Set<string>(
          Array.filterMap(Array.zip(install.connections, states), ([{ id }, state]) =>
            ConnectionState.guards.Connecting(state) ? Result.succeed(id) : Result.failVoid,
          ),
        );

        const listed = yield* ToolSource.listed(
          Array.filter(yield* sources(install), ({ name }) => !connecting.has(name)),
          ThreadTools.allNames,
          install.rules,
        );

        const given = Array.map(listed, ({ source, tools, problems }) => ({
          name: source.name,
          problems,
          tools: Array.map(tools, ({ name, description, from, readOnly }) => ({
            name,
            description,
            from,
            readOnly,
            rule: ruleFor(
              { rules: undefined, install: install.rules },
              { name, changes: !readOnly, serves: false },
            ).rule,
          })),
        }));

        const connected = yield* Effect.all(
          Array.zipWith(install.connections, states, (connection, state) => {
            const { tools = [], problems = [] } =
              given.find(({ name }) => name === connection.id) ?? {};

            return Effect.map(connections.isSignedIn(connection), (isSignedIn) =>
              Source.Connection({ connection, state, isSignedIn, tools, problems }),
            );
          }),
        );

        const ids = new Set<string>(Array.map(install.connections, ({ id }) => id));

        const yours = Array.filterMap(given, ({ name, tools, problems }) =>
          ids.has(name) || tools.length + problems.length === 0
            ? Result.failVoid
            : Result.succeed(Source.YourTools({ tools, problems })),
        );

        return [...yours, ...connected];
      }).pipe(Effect.withSpan("Toolbox.sources")),
    });
  }),
);

export * as Toolbox from "./toolbox.ts";
