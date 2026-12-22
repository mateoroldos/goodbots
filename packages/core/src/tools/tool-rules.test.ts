import { assert, it } from "@effect/vitest";
import { ToolRules } from "./tool-rules.ts";
import { RuledBy } from "@goodbots/domain/rule";
import { Schema } from "effect";
import { Tool } from "effect/ai";

it.prop(
  "without an agent's rule, only a tool that changes the outside asks, however destructive or repeatable it is",
  [Schema.Boolean, Schema.Boolean, Schema.Boolean, Schema.Boolean],
  ([openWorld, readonly, destructive, idempotent]) => {
    const tool = Tool.make("Book")
      .annotate(Tool.OpenWorld, openWorld)
      .annotate(Tool.Readonly, readonly)
      .annotate(Tool.Destructive, destructive)
      .annotate(Tool.Idempotent, idempotent);

    assert.deepStrictEqual(
      ToolRules.ruleOf(tool, { rules: undefined, install: {}, readOutside: false, webMark: true }),
      {
        rule: openWorld && !readonly ? "ask" : "allow",
        by: RuledBy.cases.Default.make({}),
      },
    );
  },
);
