import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Ruling } from "./rule.ts";
import { Rule, RuledBy, decide } from "./rule.ts";

interface Outcome {
  readonly marked: Ruling["rule"];
  readonly clean: Ruling["rule"];
  readonly coversAll: boolean;
}

/**
 * What a line that says each rule comes to in a thread that has read outside text and in one that hasn't, and whether,
 * as a default, it covers a tool that changes nothing outside.
 */
const table = {
  allow: { marked: "allow", clean: "allow", coversAll: true },
  "ask-after-outside": { marked: "ask", clean: "allow", coversAll: false },
  ask: { marked: "ask", clean: "ask", coversAll: false },
  never: { marked: "never", clean: "never", coversAll: true },
} as const satisfies Record<Rule, Outcome>;

/** The lines of one file that matter to the two tools: their own, the connection's and the default, each there or not. */
const Lines = Schema.Struct({
  Book: Schema.optionalKey(Rule),
  mail__send: Schema.optionalKey(Rule),
  "mail__*": Schema.optionalKey(Rule),
  default: Schema.optionalKey(Rule),
});

const Tool = Schema.Struct({
  name: Schema.Literals(["Book", "mail__send"]),
  changes: Schema.Boolean,
  serves: Schema.Boolean,
});

/** Which call of its tool in a turn it is. */
const Nth = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 }));

/** The line of a file that covers `tool`, by the table. */
const covering = (lines: typeof Lines.Type, tool: typeof Tool.Type) => {
  const own = lines[tool.name];

  if (own !== undefined) {
    return { key: tool.name, rule: own };
  }

  const covers = (rule: Rule | undefined) =>
    rule !== undefined && !tool.serves && (tool.changes || table[rule].coversAll);

  const { "mail__*": connection, default: rest } = lines;

  if (tool.name === "mail__send" && connection !== undefined && covers(connection)) {
    return { key: "mail__*", rule: connection };
  }

  return rest !== undefined && covers(rest) ? { key: "default", rule: rest } : undefined;
};

it.prop(
  "a tool follows the closest line of its agent's file, else of goodbots.yaml, whose never no agent loosens, else runs, but for every 10th change",
  [Lines, Lines, Tool, Schema.Boolean, Nth],
  ([rules, install, tool, outside, nth]) => {
    const thread = outside ? "marked" : "clean";
    const own = covering(rules, tool);
    const shared = covering(install, tool);

    const byLine = (): Ruling => {
      if (shared !== undefined && (own === undefined || shared.rule === "never")) {
        return { rule: table[shared.rule][thread], by: RuledBy.cases.InstallFile.make(shared) };
      }

      return own === undefined
        ? { rule: "allow", by: RuledBy.cases.Default.make({}) }
        : { rule: table[own.rule][thread], by: RuledBy.cases.AgentFile.make(own) };
    };

    const expected = byLine();

    assert.deepStrictEqual(
      decide({ rules, install, outside }, tool, nth),
      expected.rule === "allow" && tool.changes && [10, 20, 30].includes(nth)
        ? { rule: "ask", by: RuledBy.cases.ManyCalls.make({ count: nth }) }
        : expected,
    );
  },
  { arbitrary: { runs: 2000 } },
);

it.prop(
  "while the install's rules can't be read, a tool asks for that reason, unless its agent never may use it",
  [Lines, Tool, Schema.Boolean, Nth],
  ([rules, tool, outside, nth]) => {
    const own = covering(rules, tool);

    assert.deepStrictEqual<Ruling>(
      decide({ rules, install: "unreadable", outside }, tool, nth),
      own?.rule === "never"
        ? { rule: "never", by: RuledBy.cases.AgentFile.make(own) }
        : { rule: "ask", by: RuledBy.cases.InstallUnreadable.make({}) },
    );
  },
);
