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

const toolNamed = (name: string): ToolSource.Tool => ({
  name,
  description: "",
  parameters: { type: "object" },
  readOnly: false,
  from: "Somewhere",
});

/** A tool that says what it takes in `length` characters, and a few more. */
const saying = (name: string, length: number): ToolSource.Tool => ({
  ...toolNamed(name),
  parameters: { type: "object", description: "a".repeat(length) },
});

const giving = (
  name: string,
  tools: ReadonlyArray<string>,
  problems = Array.empty<SourceProblem>(),
) =>
  source(
    name,
    Effect.succeed({
      tools: Array.map(tools, toolNamed),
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

/** What is said of tools left out for their names. */
const leftOut = (name: string) =>
  `Left out: ${name}. Each has the name of another tool, or one goodbots can't use.`;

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
          [
            `linear: ${leftOut(`shared, Remember, four, ${Array.join(Array.take(unusable, 7), ", ")} and 1 more`)}`,
          ],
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
      Array.map(listed?.problems ?? [], ({ why, isLimit }) => [why, isLimit]),
      [
        [
          "goodbots offers 100 tools of one source at most, and 200,000 characters of what they say. Left out: tool-102, tool-103.",
          true,
        ],
      ],
    );
  }),
);

it.effect("leaves out a tool too long for a turn, and those past what a turn can hold", () =>
  Effect.gen(function* () {
    const tools = [
      saying("huge", 200_000),
      saying("one", 90_000),
      saying("two", 90_000),
      saying("three", 90_000),
      saying("small", 100),
    ];

    const [listed] = yield* ToolSource.listed(
      [source("linear", Effect.succeed({ tools, problems: [] }))],
      new Set(),
      {},
    );

    assert.deepStrictEqual(
      Array.map(listed?.tools ?? [], ({ name }) => name),
      ["one", "two", "small"],
    );
    assert.include(listed?.problems[0]?.why, "Left out: huge, three.");
  }),
);

it.effect("asks a source again while it may still give the tool of an approved call", () =>
  Effect.gen(function* () {
    let asked = 0;

    const loading = source(
      "tools/",
      Effect.sync(() => {
        asked += 1;

        const problems = [{ file: "tools/broken.ts", why: "It has a typo." }];

        return asked < 3
          ? { tools: [], problems, unloaded: ["send-mail", "broken"] }
          : { tools: [toolNamed("send-mail")], problems, unloaded: ["broken"] };
      }),
    );

    const listedFor = (awaited: string) =>
      Effect.map(ToolSource.listed([loading], new Set(), {}, [awaited]), ([given]) =>
        Array.map(given?.tools ?? [], ({ name }) => name),
      );

    const reading = yield* Effect.forkChild(listedFor("send-mail"));

    yield* TestClock.adjust("2 seconds");

    assert.deepStrictEqual(yield* Fiber.join(reading), ["send-mail"]);
    // A tool that is gone isn't waited for, whatever is wrong with another.
    assert.deepStrictEqual(yield* listedFor("gone"), ["send-mail"]);

    asked = 0;

    // Nor is another connection's, which this source can't have.
    assert.deepStrictEqual(yield* listedFor("linear__find"), []);
  }),
);

it.each([
  ["tools/", { default: "never", "send-invoice": "allow" }, {}, true],
  ["linear", undefined, { default: "never", linear__search: "allow" }, true],
  ["linear", { default: "never", "send-invoice": "allow" }, {}, false],
  ["tools/", { default: "never", WebSearch: "allow", linear__search: "allow" }, {}, false],
  ["linear", { "linear__*": "allow" }, { default: "never" }, false],
] as const)(
  "says what is wrong with %s under %o and the install's %o: %s",
  (name, rules, install, isSaid) => {
    const problems = [{ source: name, why: "It broke." }];
    const listed = [{ source: source(name, Effect.never), tools: [], problems }];

    assert.deepStrictEqual(
      ToolSource.problemsFor(listed, { rules, install }),
      isSaid ? problems : [],
    );
  },
);
