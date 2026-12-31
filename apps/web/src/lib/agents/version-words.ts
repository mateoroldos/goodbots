import type { AgentPart } from "@goodbots/domain/agent";

const words = {
  name: "name",
  face: "face",
  model: "model",
  steps: "step limit",
  rules: "rules",
  instructions: "instructions",
} as const satisfies Record<AgentPart, string>;

const listed = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** What a version changed: "Changed its name, face and rules". */
export const changeWords = (parts: ReadonlyArray<AgentPart>) =>
  `Changed its ${listed.format(parts.map((part) => words[part]))}`;
