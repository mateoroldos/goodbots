import { assert, it } from "@effect/vitest";
import { Record, Schema } from "effect";
import { Rule, Rules, ruleFor } from "./rule.ts";

it.prop(
  "an agent's rule for a tool wins, whatever the tool does",
  [Rules, Schema.String, Rule, Schema.Literals(["inside", "reads", "writes"])],
  ([rules, tool, rule, reach]) => {
    assert.strictEqual(ruleFor(Record.set(rules, tool, rule), tool, reach), rule);
  },
);
