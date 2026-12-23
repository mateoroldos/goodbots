import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Ruling } from "./rule.ts";
import { InstallRules, Rule, RuledBy, decide } from "./rule.ts";

/** What a line that says each rule comes to, in a thread that has read outside text and in one that hasn't. */
const outcomes = {
  allow: { marked: "allow", clean: "allow" },
  "ask-after-outside": { marked: "ask", clean: "allow" },
  ask: { marked: "ask", clean: "ask" },
  never: { marked: "never", clean: "never" },
} as const satisfies Record<Rule, { readonly marked: Rule; readonly clean: Rule }>;

/** The rules for `Book`, when it has a line. */
const book = (rule: Rule | undefined) => (rule === undefined ? {} : { Book: rule });

it.prop(
  "a tool runs unless a line says otherwise: its agent's, else the install's, whose never no agent loosens",
  [Schema.UndefinedOr(Rule), Schema.UndefinedOr(Rule), Schema.Boolean],
  ([own, install, outside]) => {
    const thread = outside ? "marked" : "clean";

    const decided = decide(
      { rules: book(own), install: { ...book(install), Search: "never" }, outside },
      "Book",
    );

    if (install !== undefined && (own === undefined || install === "never")) {
      assert.deepStrictEqual<Ruling>(decided, {
        rule: outcomes[install][thread],
        by: RuledBy.cases.InstallFile.make({ key: "Book", rule: install }),
      });
    } else if (own !== undefined) {
      assert.deepStrictEqual<Ruling>(decided, {
        rule: outcomes[own][thread],
        by: RuledBy.cases.AgentFile.make({ key: "Book", rule: own }),
      });
    } else {
      assert.deepStrictEqual<Ruling>(decided, {
        rule: "allow",
        by: RuledBy.cases.Default.make({}),
      });
    }
  },
);

it.prop(
  "while the install's rules can't be read, a tool asks for that reason, unless its agent never may use it",
  [Schema.UndefinedOr(Rule), Schema.Boolean],
  ([own, outside]) => {
    const install = InstallRules.make("unreadable");

    assert.deepStrictEqual<Ruling>(
      decide({ rules: book(own), install, outside }, "Book"),
      own === "never"
        ? { rule: own, by: RuledBy.cases.AgentFile.make({ key: "Book", rule: own }) }
        : { rule: "ask", by: RuledBy.cases.InstallUnreadable.make({}) },
    );
  },
);
