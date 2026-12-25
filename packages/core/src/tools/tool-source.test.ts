import { assert, it } from "@effect/vitest";
import type { SourceProblem } from "@goodbots/domain/tool-problem";
import { Array, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { ToolSource } from "./tool-source.ts";

const source = (name: string, list: ToolSource.Interface["list"]): ToolSource.Interface => ({
  name,
  list,
  call: () => Effect.succeed("Done."),
});

const giving = (
  name: string,
  tools: ReadonlyArray<string>,
  problems = Array.empty<SourceProblem>(),
) =>
  source(
    name,
    Effect.succeed({
      tools: Array.map(tools, (tool) => ({
        name: tool,
        description: "",
        parameters: { type: "object" },
        readOnly: false,
        from: name,
      })),
      problems,
    }),
  );

const unusable = [
  "default",
  "has space",
  "a.b",
  "ünï",
  "",
  "x".repeat(65),
  "toString",
  "__proto__",
];

const leftOut = (name: string) =>
  `Its tool ${name} is left out: another tool has that name, or goodbots can't use it.`;

it.effect("gives what each source can load, and says which part of which source it can't", () =>
  Effect.gen(function* () {
    const reading = yield* Effect.forkChild(
      ToolSource.listed(
        [
          giving(
            "tools/",
            ["one", "shared"],
            [{ file: "tools/two.ts", why: "It has a typo.", fix: "Fix it." }],
          ),
          giving("linear", ["three", "shared", "Remember", "four", "four", ...unusable]),
          source("broken", Effect.die("no")),
          source("slow", Effect.never),
        ],
        new Set(["Remember"]),
        {},
      ),
    );

    yield* TestClock.adjust("5 seconds");

    const listed = yield* Fiber.join(reading);

    assert.deepStrictEqual(
      Array.map(listed, ({ source, tools, problems }) => [
        source.name,
        Array.map(tools, ({ name }) => name),
        Array.map(problems, (problem) => `${problem.file ?? problem.source}: ${problem.why}`),
      ]),
      [
        ["tools/", ["one"], ["tools/two.ts: It has a typo.", `tools/: ${leftOut("shared")}`]],
        [
          "linear",
          ["three"],
          Array.map(
            ["shared", "Remember", "four", ...unusable],
            (name) => `linear: ${leftOut(name)}`,
          ),
        ],
        ["broken", [], ["broken: It broke, and the log says how."]],
        ["slow", [], ["slow: It took too long to answer."]],
      ],
    );
  }),
);

it.effect("offers 100 tools of a source, not counting those goodbots.yaml never allows", () =>
  Effect.gen(function* () {
    const names = Array.makeBy(103, (n) => `tool-${n + 1}`);

    const [listed] = yield* ToolSource.listed([giving("linear", names)], new Set(), {
      "tool-1": "never",
    });

    assert.deepStrictEqual(
      Array.map(listed?.tools ?? [], ({ name }) => name),
      Array.take(names, 101),
    );
    assert.deepStrictEqual(
      Array.map(listed?.problems ?? [], ({ why }) => why),
      ["goodbots offers 100 tools of one source at most. Left out: tool-102, tool-103."],
    );
  }),
);
