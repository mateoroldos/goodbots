import { assert, it } from "@effect/vitest";
import { ToolRules } from "@goodbots/core/tool-rules";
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

    assert.strictEqual(
      ToolRules.ruleOf(tool, { rules: undefined, readOutside: false }),
      openWorld && !readonly ? "ask" : "allow",
    );
  },
);
