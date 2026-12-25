import { BunServices } from "@effect/platform-bun";
import type { ToolSource } from "@goodbots/core/tool-source";
import { lineOf } from "@goodbots/domain/tool-problem";
import { Array, Console, Effect, Layer, Option, Schema, String } from "effect";
import { Secrets } from "./secrets.ts";
import { WorkspaceFolder } from "./workspace-folder.ts";

/** What the command was asked for can't be done, and why. */
class Refused extends Schema.TaggedError<Refused, { readonly brand: unique symbol }>()(
  "ToolCommand.Refused",
  { message: Schema.String },
) {}

const decodeInput = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Your tools, a line each. With none it says how to write one, unless you did and it has a problem. */
const listed = ({ tools, problems }: ToolSource.Given, folder: string) =>
  Array.isReadonlyArrayNonEmpty(tools) || Array.isReadonlyArrayNonEmpty(problems)
    ? Array.map(tools, ({ name, description }) => `${name}: ${description}`)
    : [
        `No tools in ${folder} yet. Write one there, such as create-invoice.ts: packages/tool/src/guide.md shows how.`,
      ];

const explained = ({ name, description, parameters }: ToolSource.Tool) =>
  `${name}: ${description}\n\nIts input:\n${JSON.stringify(parameters, null, 2)}\n\nRun it with: bun run tool ${name} '{ … }'`;

/**
 * Runs the tool `name` with `json` as an agent would, and prints its answer. Without `json` it prints the input the tool
 * takes, and without `name` your tools, failing if something is wrong with one.
 */
export const run = Effect.fn("ToolCommand.run")(
  function* ([name, json]: ReadonlyArray<string>) {
    const own = yield* WorkspaceFolder.ownTools;
    const folder = yield* WorkspaceFolder.tools;

    if (name !== undefined && json !== undefined) {
      const input = yield* Effect.mapError(
        decodeInput(json),
        () => new Refused({ message: `The input isn't JSON: ${json}` }),
      );

      const { answer, printed } = yield* own.run(name, input);

      // Apart from the answer, so another program can read that alone.
      if (printed !== "") {
        yield* Console.error(String.trimEnd(printed));
      }

      const text = yield* Effect.mapError(
        Effect.fromResult(answer),
        ({ note = "", message }) =>
          new Refused({
            message: Array.join(Array.filter([note, message], String.isNonEmpty), "\n"),
          }),
      );

      // The process ends after this, and a console wouldn't wait for a slow reader to take a long answer.
      return yield* Effect.promise(() => Bun.write(Bun.stdout, `${text}\n`));
    }

    const given = yield* own.listAll;
    const { tools } = given;

    const problems = Array.map(given.problems, (problem) => ({
      ...problem,
      source: own.source.name,
    }));

    if (name === undefined) {
      yield* Effect.forEach(listed(given, folder), (line) => Console.log(line));

      return Array.isReadonlyArrayNonEmpty(problems)
        ? yield* new Refused({
            message: `\nProblems:\n${Array.join(Array.map(problems, lineOf), "\n")}`,
          })
        : undefined;
    }

    const tool = Array.findFirst(tools, (tool) => tool.name === name);
    const its = Array.filter(problems, ({ file }) => file === `tools/${name}.ts`);

    if (Option.isNone(tool)) {
      return yield* new Refused({
        message: Array.isReadonlyArrayNonEmpty(its)
          ? Array.join(Array.map(its, lineOf), "\n")
          : Array.join([`There is no tool ${name}.`, "", ...listed(given, folder)], "\n").trimEnd(),
      });
    }

    yield* Console.log(Array.join([explained(tool.value), ...Array.map(its, lineOf)], "\n\n"));
  },
  Effect.scoped,
  Effect.provide(Secrets.layer.pipe(Layer.provideMerge(BunServices.layer))),
);

export * as ToolCommand from "./tool-command.ts";
