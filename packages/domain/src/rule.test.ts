import { assert, it } from "@effect/vitest";
import { Record, Schema } from "effect";
import { Rule, Rules, ruleFor } from "./rule.ts";

it.prop(
  "an agent's rule for a tool wins, whatever the tool does",
  [Rules, Schema.String, Rule, Schema.Literals(["inside", "reads", "writes"])],
  ([rules, tool, rule, reach]) => {
    assert.strictEqual(
      ruleFor({ rules: Record.set(rules, tool, rule), readOutside: false }, tool, reach),
      rule,
    );
  },
);

it.prop(
  "a turn that read outside never changes anything there without asking, and keeps every other rule",
  [Schema.UndefinedOr(Rule), Schema.Literals(["inside", "reads", "writes"])],
  ([rule, reach]) => {
    const rules = rule === undefined ? undefined : { Book: rule };
    const usual = ruleFor({ rules, readOutside: false }, "Book", reach);

    assert.strictEqual(
      ruleFor({ rules, readOutside: true }, "Book", reach),
      reach === "writes" && usual !== "never" ? "ask" : usual,
    );
  },
);
