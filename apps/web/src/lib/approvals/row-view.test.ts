import { assert, it } from "@effect/vitest";
import { MemoryId } from "@goodbots/domain/memory";
import { Held } from "@goodbots/core/held";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { ToolRules } from "@goodbots/core/tool-rules";
import { WebTools } from "@goodbots/core/web-tools";
import type { Policy } from "@goodbots/domain/rule";
import { Given } from "@goodbots/domain/given";
import { Origin } from "@goodbots/domain/origin";
import { RuledBy } from "@goodbots/domain/rule";
import type { Rhythm } from "@goodbots/domain/schedule";
import { ScheduleId, Weekday } from "@goodbots/domain/schedule";
import { DateTime, Schema } from "effect";
import type { Asked } from "#lib/tools/call-view.ts";
import { callView } from "#lib/tools/call-view.ts";
import { rowView } from "./row-view.ts";
import { readable } from "#lib/text/agent-text.ts";

const uuid = "019b0000-0000-7000-8000-000000000000";

const id = MemoryId.fromUuid(uuid);

const inRio = {
  project: { title: "Trip to Rio", status: "Looking" },
  memory: { text: "Sofi flies at noon" },
  schedule: undefined,
};

const byRule = RuledBy.cases.InstallFile.make({ key: "any", rule: "ask" });

const url = "https://booking.example.com/ipanema";

const besideIt = { project: "Trip to Rio", who: "Randal" };

const rowOf = (
  name: string,
  params: Schema.JsonObject,
  ruledBy: RuledBy = byRule,
  held: Pick<Asked, "read" | "given"> = {},
) => {
  const asked = { isOutside: false, call: { name, params }, ruledBy, ...held };

  return rowView(asked, callView(asked, inRio), besideIt);
};

/** A policy under which every tool here asks by a line in its agent's file. */
const asking: Policy = {
  rules: { WebFetch: "ask", Remember: "ask" },
  install: {},
  outside: false,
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

    const asked = { isOutside, call: { name, params }, ruledBy: byRule };

    const call = callView(asked, inRio);
    const row = rowView(asked, call, besideIt);

    if (row.kind === "review") {
      return;
    }

    const shown = [call.title, row.on, row.detail].join("\n");

    assert.isFalse(isOutside);

    for (const [key, value] of Object.entries(params)) {
      assert.include(shown, wordsOf(name, key, `${value}`));
    }
  },
  { arbitrary: { runs: 2000 } },
);

it("a short call to a tool goodbots knows can be approved on its row", () => {
  assert.deepStrictEqual(rowOf("WebFetch", { url }), {
    kind: "approve",
    detail: url,
    schedule: undefined,
    was: undefined,
    isAddress: true,
    on: undefined,
  });
  assert.deepStrictEqual(rowOf("Remember", { text: "Sofi flies at noon", scope: "global" }), {
    kind: "approve",
    detail: "Sofi flies at noon",
    schedule: undefined,
    was: undefined,
    isAddress: false,
    on: "For every thread",
  });
  assert.include(rowOf("Forget", { id }), { kind: "approve", detail: "Sofi flies at noon" });
  assert.strictEqual(rowOf("SetProjectStatus", { status: "Booked" }).kind, "approve");
});

it("a schedule's title has its own place on its row", () => {
  const when = { days: ["monday"], times: ["07:00"] };

  assert.include(rowOf("AddSchedule", { title: "Rio", ask: "Check it.", when }), {
    kind: "approve",
    detail: "Check it.",
    schedule: "Rio",
    on: "Every Monday at 07:00, in your time zone",
  });
});

it("a row that replaces a status shows both, and is opened first when they don't both fit", () => {
  const asked = {
    isOutside: false,
    call: { name: "SetProjectStatus", params: { status: "Booked" } },
    ruledBy: byRule,
  };

  const over = (status: string) => {
    const project = { title: "Trip to Rio", status };

    return rowView(asked, callView(asked, { ...inRio, project, isWaiting: true }), besideIt);
  };

  assert.include(over("Looking"), { kind: "approve", was: "Looking", detail: "Booked" });
  assert.strictEqual(over("Looking. ".repeat(16).trim()).kind, "review");
});

/** The row of a change to a schedule that ran by `old`. */
const changing = (
  params: { readonly when?: Rhythm; readonly zone?: string },
  old: Rhythm,
  title = "Rio",
) => {
  const asked = {
    isOutside: false,
    call: { name: "ChangeSchedule", params: { id: ScheduleId.fromUuid(uuid), ...params } },
    ruledBy: byRule,
  };

  const schedule = {
    title,
    ask: "Check it.",
    when: old,
    zone: DateTime.zoneMakeNamedUnsafe("Europe/Madrid"),
  };

  return rowView(asked, callView(asked, { ...inRio, schedule, isWaiting: true }), besideIt);
};

it("a schedule that moves is opened first, to see when it ran before", () => {
  const when = { days: ["monday"], times: ["07:00"] } as const;
  const params = { when, zone: "Europe/Madrid" };

  assert.deepStrictEqual(
    [changing(params, { everyMinutes: 60 }).kind, changing(params, when).kind],
    ["review", "approve"],
  );
});

it("a schedule's title never passes for what changes", () => {
  const title = "Every Friday at 09:00";
  const when = { days: ["monday"], times: ["07:00"] } as const;

  assert.include(changing({ when }, when, title), {
    kind: "approve",
    detail: "Every Monday at 07:00, in its own time zone, now Europe/Madrid",
    schedule: title,
    on: undefined,
  });
  assert.include(changing({ when }, { everyMinutes: 60 }, title), {
    kind: "review",
    about: `Schedule: ${title}`,
  });
  // It changes nothing.
  assert.strictEqual(changing({}, when, title).kind, "review");
});

it("a rule that asks, and nothing to warn about, leaves the button on the row", () => {
  assert.strictEqual(rowOf("Remember", { text: "Sofi flies" }, ruledBy(asking)).kind, "approve");
});

it.each([
  ["a tool goodbots doesn't know", rowOf("Bash", { command: "ls" })],
  ["a param without words", rowOf("WebSearch", { query: "flights", limit: 3 })],
  [
    "a schedule at more times than a row has room for",
    rowOf("AddSchedule", {
      title: "Rio",
      ask: "Check it.",
      when: {
        days: Weekday.literals,
        times: ["07:00", "09:00", "11:00", "13:00", "15:00", "17:00", "19:00", "21:00", "23:00"],
      },
    }),
  ],
  ["a long text", rowOf("SetProjectStatus", { status: "Booked. ".repeat(19).trim() })],
  ["a line break, which a row hides", rowOf("Remember", { text: "Booked\n\nNot yet" })],
  [
    "a new site, allowed from then on",
    rowOf("WebFetch", { url }, RuledBy.cases.NewSite.make({ site: "booking.example.com" })),
  ],
  [
    "a call that asks as the agent repeats itself",
    rowOf("Remember", { text: "Sofi flies" }, RuledBy.cases.ManyCalls.make({ count: 10 })),
  ],
  [
    "an address the agent may have made up, under a rule that asks",
    rowOf("WebFetch", { url }, WebTools.fetchRuling(asking, Held.nothing)({ url }).by),
  ],
  [
    "a call that asks as its thread has read outside text",
    rowOf(
      "Remember",
      { text: "Sofi flies" },
      ruledBy({ rules: { Remember: "ask-after-outside" }, install: {}, outside: true }),
    ),
  ],
  [
    "a call outside text may have asked for, under a rule that asks",
    rowOf("Remember", { text: "Sofi flies" }, ruledBy(asking), {
      read: [Origin.cases.Tool.make({ name: "WebSearch" })],
    }),
  ],
  [
    "a call a status with outside text behind it may have asked for, under a rule that asks",
    rowOf("Remember", { text: "Sofi flies" }, ruledBy(asking), {
      given: [
        Given.cases.Status.make({ origins: [Origin.cases.Tool.make({ name: "WebSearch" })] }),
      ],
    }),
  ],
  [
    "a call while goodbots.yaml's rules can't be read, under an agent's rule that asks",
    rowOf("Remember", { text: "Sofi flies" }, ruledBy({ ...asking, install: "unreadable" })),
  ],
])("%s is opened first", (_, { kind }) => {
  assert.strictEqual(kind, "review");
});

it.each([
  [
    "its file",
    "Edit",
    { replace_all: true, file_path: "/notes/rio.md", old: "a" },
    "/notes/rio.md",
  ],
  [
    "the ends of a long path",
    "Edit",
    { file_path: `/home/sofi/${"projects/".repeat(12)}threads.remote.ts` },
    `/home/sofi/${"projects/".repeat(4)}p…${"projects/".repeat(6)}threads.remote.ts`,
  ],
  ["a text further in", "Create", { count: 2, event: { title: "Dinner" } }, "Dinner"],
  ["one line of many", "Bash", { command: "ls\n\n  -la" }, "ls -la"],
  ["what goodbots' own tool says", "WebSearch", { query: "flights", limit: 3 }, "flights"],
  [
    "what will run, not what the agent says of it",
    "Bash",
    { description: "List files", cwd: "/tmp", command: "rm -rf rio" },
    "rm -rf rio",
  ],
  [
    "a command and its arguments",
    "shell",
    { reason: "Tidy up", command: ["bash", "-lc", "rm -rf rio"] },
    "bash -lc rm -rf rio",
  ],
  ["what the agent says when that is all", "Ask", { description: "Tidy up" }, "Tidy up"],
  ["nothing when it holds no text", "Create", { count: 2, note: " " }, undefined],
] as const)("a row to open first names %s", (_, name, params, about) => {
  assert.include(rowOf(name, params), { kind: "review", about });
});
