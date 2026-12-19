import { assert, it } from "@effect/vitest";
import { Schema, String } from "effect";
import { AgentId } from "./agent.ts";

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
