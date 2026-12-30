import { assert, it } from "@effect/vitest";
import { Option, Schema, String } from "effect";
import { AgentDraft, AgentId, agentIdOf, changeLines } from "./agent.ts";

const Word = Schema.NonEmptyArray(
  Schema.Literals(String.split("abcdefghijklmnopqrstuvwxyz0123456789", "")),
);

const Words = Schema.NonEmptyArray(Word);

const idOf = (words: typeof Words.Type) => words.map((word) => word.join("")).join("-");

const isAgentId = Schema.is(AgentId);

it.prop(
  "words of lowercase letters and digits, joined by single dashes, are an agent id",
  [Words],
  ([words]) => {
    assert.isTrue(isAgentId(idOf(words)));
  },
);

it.prop(
  "an agent id holds no other character, anywhere",
  [Words, Schema.Literals(["R", "_", " ", ".", "é", "/"]), Schema.Int],
  ([words, other, at]) => {
    const id = idOf(words);
    const index = Math.abs(at) % (id.length + 1);

    assert.isFalse(isAgentId(`${id.slice(0, index)}${other}${id.slice(index)}`));
  },
);

it.prop(
  "an agent id neither starts nor ends with a dash, nor holds two in a row",
  [Words, Schema.Literals(["-{}", "{}-", "{}--{}"])],
  ([words, dashed]) => {
    assert.isFalse(isAgentId(dashed.replaceAll("{}", idOf(words))));
  },
);

it.each([
  ["Trip planner", "trip-planner"],
  ["  Ana's  helper (v2)! ", "anas-helper-v2"],
  ["Ñandú", "nandu"],
  ["a".repeat(59) + " b", "a".repeat(59)],
])("an agent called %s gets the id %s", (name, id) => {
  assert.deepStrictEqual(agentIdOf(name), Option.some(id));
});

it("a name without a letter of a to z or a digit gives no id", () => {
  assert.deepStrictEqual(agentIdOf("旅行 🧳"), Option.none());
});

const isDraft = Schema.is(AgentDraft);
const isName = (name: string) => isDraft({ name, instructions: "" });

it.each([
  ["a zero-width space", "\u200B"],
  ["a right-to-left mark", "\u200F"],
  ["a joiner", "\u200D"],
  ["a soft hyphen", "\u00AD"],
  ["a Hangul filler", "\u3164"],
  ["a blank in braille", "\u2800"],
  ["a lost character", "\uFFFD"],
])("%s alone is no name", (_, name) => {
  assert.isFalse(isName(name));
});

it.each(["李雷", "मीरा", "סוכן 2", "مريم", "🧳", "👨\u200D👩\u200D👧", "1️⃣", "Zoë"])(
  "%s is a name",
  (name) => {
    assert.isTrue(isName(name));
  },
);

const planner = "You plan trips.\n\n- Be brief.\n- Cheapest first.\n* Ask twice.\n* Ask twice.";

it.each([
  ["a line, given without its mark", "Be brief.", "Be kind.", "- Be brief.", "- Be kind."],
  ["a line, given with it", "- Be brief.", "- Be kind.", "- Be brief.", "- Be kind."],
  ["one line into two", "Be brief.", "Be kind.\nBe calm.", "- Be brief.", "- Be kind.\n- Be calm."],
  [
    "two lines into none",
    "- Be brief.\n- Cheapest first.",
    "",
    "- Be brief.\n- Cheapest first.\n",
    "",
  ],
  [
    "the end, with a new line",
    "",
    "Be kind.",
    "* Ask twice.\n* Ask twice.",
    "* Ask twice.\n* Ask twice.\n* Be kind.",
  ],
])("changes %s, and no other line", (_, replace, next, before, after) => {
  assert.deepStrictEqual(
    changeLines(planner, { replace, with: next }),
    Option.some(planner.replace(before, after)),
  );
});

it.each([
  ["aren't there", "Be loud."],
  ["are only a part of one", "brief"],
  ["are there twice", "Ask twice."],
])("changes nothing when the lines to replace %s", (_, replace) => {
  assert.deepStrictEqual(changeLines(planner, { replace, with: "Be kind." }), Option.none());
});
