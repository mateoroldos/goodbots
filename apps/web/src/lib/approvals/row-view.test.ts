import { assert, it } from "@effect/vitest";
import { MemoryId } from "@goodbots/domain/memory";
import { Held } from "@goodbots/core/held";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { ToolRules } from "@goodbots/core/tool-rules";
import { WebTools } from "@goodbots/core/web-tools";
import type { Policy } from "@goodbots/domain/rule";
import { RuledBy } from "@goodbots/domain/rule";
import { Schema } from "effect";
import { rowView } from "./row-view.ts";
import { readable } from "#lib/text/agent-text.ts";

const id = MemoryId.fromUuid("019b0000-0000-7000-8000-000000000000");

const inRio = { project: { title: "Trip to Rio" }, memory: { text: "Sofi flies at noon" } };

const byRule = RuledBy.cases.InstallFile.make({ key: "any", rule: "ask" });

const url = "https://booking.example.com/ipanema";

const rowOf = (name: string, params: Schema.JsonObject, ruledBy: RuledBy = byRule) =>
  rowView({ isOutside: false, call: { name, params }, ruledBy }, inRio, "Randal");

/** A policy under which every tool here asks by a line in its agent's file. */
const asking: Policy = {
  rules: { WebFetch: "ask", Remember: "ask" },
  install: {},
  readOutside: false,
  webMark: true,
};

const ruledBy = (policy: Policy) => ToolRules.ruleOf(MemoryTools.Remember, policy).by;

const Value = Schema.Union([Schema.String, Schema.Int, Schema.Boolean, Schema.Null]);

/** The words that say one param of goodbots' own tools on a row. */
const wordsOf = (name: string, key: string, value: string) => {
  switch (`${name}.${key}`) {
    case "SetProjectStatus.status":
    case "WebFetch.url":
    case "WebSearch.query":
    case "Remember.text":
      return readable(value);
    case "Remember.scope":
      return value === "global" ? "For every thread" : "For the threads in Trip to Rio";
    case "Forget.id":
      return "Sofi flies at noon";
    default:
      return `no words for ${key}`;
  }
};

const paramsOf = (name: string, text: string, scope: string) => {
  switch (name) {
    case "WebFetch":
      return { url: `${url}?q=${encodeURIComponent(text.toWellFormed())}` };
    case "WebSearch":
      return { query: text };
    case "Remember":
      return { text, scope };
    case "Forget":
      return { id };
    default:
      return { status: text };
  }
};

it.prop(
  "a row that can approve a call shows every one of its params",
  [
    Schema.Literals(["SetProjectStatus", "WebFetch", "WebSearch", "Remember", "Forget", "Bash"]),
    Schema.String,
    Schema.Literals(["project", "global", "both"]),
    Schema.Record(Schema.String, Value),
    Schema.Boolean,
  ],
  ([name, text, scope, extra, isOutside]) => {
    const params = { ...paramsOf(name, text, scope), ...extra };

    const { title, beside, quick } = rowView(
      { isOutside, call: { name, params }, ruledBy: byRule },
      inRio,
      "Randal",
    );

    if (quick === undefined) {
      return;
    }

    const shown = [title, beside, quick.detail].join("\n");

    assert.isFalse(isOutside);

    for (const [key, value] of Object.entries(params)) {
      assert.include(shown, wordsOf(name, key, `${value}`));
    }
  },
  { arbitrary: { runs: 2000 } },
);

it("a short call to a tool goodbots knows can be approved on its row", () => {
  assert.deepStrictEqual(rowOf("WebFetch", { url }), {
    title: "Read a page on booking.example.com",
    tool: undefined,
    beside: "Randal, in Trip to Rio",
    quick: { detail: url, isAddress: true, approve: "Read page" },
  });
  assert.deepStrictEqual(rowOf("Remember", { text: "Sofi flies at noon", scope: "global" }), {
    title: "Remember this",
    tool: undefined,
    beside: "For every thread · Randal, in Trip to Rio",
    quick: { detail: "Sofi flies at noon", isAddress: false, approve: "Remember" },
  });
  assert.strictEqual(rowOf("Forget", { id }).quick?.detail, "Sofi flies at noon");
  assert.strictEqual(rowOf("SetProjectStatus", { status: "Booked" }).quick?.approve, "Set status");
});

it("a rule that asks, and nothing to warn about, leaves the button on the row", () => {
  assert.isDefined(rowOf("Remember", { text: "Sofi flies" }, ruledBy(asking)).quick);
});

it.each([
  ["a tool goodbots doesn't know", rowOf("Bash", { command: "ls" })],
  ["a param without words", rowOf("WebSearch", { query: "flights", limit: 3 })],
  ["more than two lines", rowOf("SetProjectStatus", { status: "Booked. ".repeat(18).trim() })],
  ["a line break, which a row hides", rowOf("SetProjectStatus", { status: "Booked\n\nNot yet" })],
  [
    "a new site, allowed from then on",
    rowOf("WebFetch", { url }, RuledBy.cases.NewSite.make({ site: "booking.example.com" })),
  ],
  [
    "an address the agent may have made up, under a rule that asks",
    rowOf("WebFetch", { url }, WebTools.fetchRuling(asking, Held.nothing)({ url }).by),
  ],
  [
    "a call in a turn that read the web, under a rule that asks",
    rowOf("Remember", { text: "Sofi flies" }, ruledBy({ ...asking, readOutside: true })),
  ],
  [
    "a call while goodbots.yaml's rules can't be read",
    rowOf(
      "Remember",
      { text: "Sofi flies" },
      ruledBy({ ...asking, rules: undefined, install: "unreadable" }),
    ),
  ],
  ["capitals past two lines", rowOf("SetProjectStatus", { status: "W".repeat(140) })],
  ["one letter as wide as a line", rowOf("SetProjectStatus", { status: "\uFDFD".repeat(20) })],
])("%s is opened first", (_, { quick }) => {
  assert.isUndefined(quick);
});
