import { assert, it } from "@effect/vitest";
import { Record, Schema } from "effect";
import { Rule, Rules, ruleFor } from "./rule.ts";

it.prop(
  "an agent's rule for a tool wins, whatever the tool does",
  [Rules, Schema.String, Rule, Schema.Boolean],
  ([rules, tool, rule, outside]) => {
    assert.strictEqual(ruleFor(Record.set(rules, tool, rule), tool, outside), rule);
  },
);

it.prop(
  "without one, a tool that acts outside goodbots asks, and any other runs",
  [Schema.String, Schema.Boolean],
  ([tool, outside]) => {
    assert.strictEqual(ruleFor(undefined, tool, outside), outside ? "ask" : "allow");
  },
);
