import { assert, it } from "@effect/vitest";
import { Connections } from "@goodbots/core/connections";
import { ToolSource } from "@goodbots/core/tool-source";
import { Toolbox } from "@goodbots/core/toolbox";
import {
  Connection,
  ConnectionId,
  ConnectionState,
  Reach,
  SignsIn,
} from "@goodbots/domain/connection";
import { Array, Effect, Layer, Stream } from "effect";
import { install } from "./fixtures.ts";

const connection = (id: string, enabled = true) =>
  Connection.make({
    id: ConnectionId.make(id),
    enabled,
    reach: Reach.cases.Web.make({
      url: `https://${id}.example/mcp`,
      signsIn: SignsIn.cases.AsItAsks.make({}),
    }),
  });

/** How each connection stands that isn't connected. */
const states = new Map<string, ConnectionState>([
  ["drive", ConnectionState.cases.Off.make({})],
  ["mail", ConnectionState.cases.NoAnswer.make({})],
  ["notes", ConnectionState.cases.Connecting.make({})],
]);

const source = (
  name: string,
  tools: ReadonlyArray<string>,
  why?: string,
): ToolSource.Interface => ({
  name,
  list: Effect.succeed({
    tools: Array.map(tools, (tool) => ({
      name: tool,
      description: `Does ${tool}.`,
      parameters: { type: "object" },
      readOnly: false,
      from: name,
    })),
    problems: why === undefined ? [] : [{ why }],
  }),
  call: () => Effect.die("No one calls it here."),
});

it.effect(
  "gives each source with the install's rules and how it stands, yours first and the rest as written",
  () =>
    Effect.gen(function* () {
      const sources = yield* (yield* Toolbox.Service).sources;

      assert.deepStrictEqual(
        Array.map(sources, (source) => [
          ...Toolbox.Source.$match(source, {
            YourTools: () => ["yours"],
            Connection: ({ connection, state }) => [connection.id, state._tag],
          }),
          Array.map(source.tools, ({ name, rule }) => `${name}: ${rule}`),
          Array.map(source.problems, ({ why }) => why),
        ]),
        [
          ["yours", ["send-invoice: allow"], []],
          ["drive", "Off", [], []],
          ["linear", "Connected", ["linear__find: allow", "linear__create: ask"], []],
          ["mail", "NoAnswer", [], ["It didn't answer."]],
          ["notes", "Connecting", [], []],
        ],
      );
    }).pipe(
      Effect.provide(
        Toolbox.layer.pipe(
          Layer.provide(
            Layer.succeed(ToolSource.Sources, () =>
              Effect.succeed([
                source("tools/", ["send-invoice"]),
                source("linear", ["linear__find", "linear__create"]),
                source("mail", [], "It didn't answer."),
                { ...source("notes", []), list: Effect.never },
              ]),
            ),
          ),
          Layer.provide(
            Layer.succeed(Connections.Service, {
              checkPublic: () => Effect.void,
              states: (connections) =>
                Effect.succeed(
                  Array.map(
                    connections,
                    ({ id }) => states.get(id) ?? ConnectionState.cases.Connected.make({}),
                  ),
                ),
              follow: Stream.never,
            }),
          ),
          Layer.provide(
            install({
              rules: { linear__create: "ask" },
              connections: [
                connection("drive", false),
                connection("linear"),
                connection("mail"),
                connection("notes"),
              ],
            }),
          ),
        ),
      ),
    ),
);
