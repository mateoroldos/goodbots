import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import type { Ruling } from "./rule.ts";
import { InstallRules, Rule, RuledBy, ruleFor } from "./rule.ts";

const reaches = Schema.Literals(["inside", "reads", "writes"]);

it.prop(
  "an agent's rule for a tool wins over the install's, except over a never, which no agent loosens",
  [Schema.UndefinedOr(Rule), Rule, reaches],
  ([own, install, reach]) => {
    const rules = own === undefined ? undefined : { Book: own };

    assert.deepStrictEqual(
      ruleFor(
        { rules, install: { Book: install, Search: "never" }, readOutside: false, webMark: true },
        "Book",
        reach,
      ),
      own === undefined || install === "never"
        ? { rule: install, by: RuledBy.cases.InstallFile.make({ key: "Book", rule: install }) }
        : { rule: own, by: RuledBy.cases.AgentFile.make({ key: "Book", rule: own }) },
    );
  },
);

it.prop(
  "while the install's rules can't be read, a tool asks unless its agent's rule is stricter",
  [Schema.UndefinedOr(Schema.Literals(["ask", "never"])), reaches],
  ([own, reach]) => {
    const unreadable: Ruling = { rule: "ask", by: RuledBy.cases.InstallUnreadable.make({}) };
    const policy = { install: InstallRules.make("unreadable"), readOutside: false, webMark: true };

    assert.deepStrictEqual(
      ruleFor({ ...policy, rules: { Book: "allow" } }, "Book", reach),
      unreadable,
    );
    assert.deepStrictEqual(
      ruleFor({ ...policy, rules: own === undefined ? undefined : { Book: own } }, "Book", reach),
      own === undefined
        ? unreadable
        : { rule: own, by: RuledBy.cases.AgentFile.make({ key: "Book", rule: own }) },
    );
  },
);

it.prop(
  "in a turn that read outside, every call that asks says so, whatever rule asks, and none changes anything there without asking, unless the web mark is off",
  [Schema.UndefinedOr(Rule), reaches, Schema.Boolean],
  ([rule, reach, webMark]) => {
    const rules = rule === undefined ? undefined : { Book: rule };
    const usual = ruleFor({ rules, install: {}, readOutside: false, webMark }, "Book", reach);

    assert.deepStrictEqual(
      ruleFor({ rules, install: {}, readOutside: true, webMark }, "Book", reach),
      usual.rule === "ask" || (webMark && usual.rule === "allow" && reach === "writes")
        ? { rule: "ask", by: RuledBy.cases.ReadOutside.make({}) }
        : usual,
    );
  },
);
