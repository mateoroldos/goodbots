import { assert, it } from "@effect/vitest";
import type { Rule } from "@goodbots/domain/rule";
import { Tool } from "effect/ai";
import { MemoryTools } from "./memory-tools.ts";
import { ResultTools } from "./result-tools.ts";
import { ToolRules } from "./tool-rules.ts";
import { WebTools } from "./web-tools.ts";

/** What a call of `tool` does under a `default` that says `rule`. */
const under = (tool: Parameters<typeof ToolRules.ruleOf>[0], rule: Rule) =>
  ToolRules.ruleOf(tool, { rules: { default: rule }, install: {}, outside: true }).rule;

it("asks by default only before a tool that changes something outside, and never drops the reader of long results", () => {
  const sender = Tool.make("SendEmail");

  assert.deepStrictEqual(
    [sender, WebTools.WebFetch, MemoryTools.Remember, ResultTools.ReadResult].map((tool) => [
      tool.name,
      under(tool, "ask"),
      under(tool, "ask-after-outside"),
      under(tool, "never"),
    ]),
    [
      ["SendEmail", "ask", "ask", "never"],
      ["WebFetch", "allow", "allow", "never"],
      ["Remember", "allow", "allow", "never"],
      ["ReadResult", "allow", "allow", "allow"],
    ],
  );
});
