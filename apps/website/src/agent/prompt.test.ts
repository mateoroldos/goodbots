import type { Face } from "@goodbots/domain/face";
import { expect, it } from "vitest";
import { promptOf } from "./prompt.ts";

const face: Face = { kind: "human", skin: "tan", tee: "red", background: "blue", head: "cap" };

it("asks for the agent's file as goodbots reads it, under the name goodbots would give it", () => {
  const prompt = promptOf({ name: " Élan  Vital ", instructions: "Be brief. ", face });

  expect(prompt)
    .toContain(`/data/workspace/agents/elan-vital.md. "With Docker" in docs/guide.md says how to put a file in:

---
name: Élan Vital
face:
  kind: human
  head: cap
  skin: tan
  tee: red
  background: blue
---

You are Élan Vital, my personal agent. Be brief.

4.`);
});

it.each(["42", "7 of Nine", "Yes", "null"])(
  "quotes %s, which YAML may not read as text",
  (name) => {
    expect(promptOf({ name, instructions: "", face })).toContain(`\nname: "${name}"\n`);
  },
);

it("names an agent whose letters no file name takes", () => {
  expect(promptOf({ name: "日本", instructions: "", face })).toContain("agents/agent.md.");
});
