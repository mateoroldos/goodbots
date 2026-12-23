import { AgentId } from "@goodbots/domain/agent";
import { expect, it } from "vitest";
import { firstStep, isFirstRun } from "#lib/first-run/first-step.ts";

const agent = { id: AgentId.make("ada"), name: "Ada", face: undefined, hasOwnModel: false };
const own = { ...agent, hasOwnModel: true };

const start = { agent, model: undefined, isLater: false };

it.each([
  ["no agent", { agent: undefined, model: "ChatGPT" }, { step: "agent" }],
  ["an agent alone", {}, { step: "model", agent }],
  ["a model", { model: "ChatGPT" }, { step: "hello", agent, model: "ChatGPT" }],
  ["no model, for later", { isLater: true }, { step: "hello", agent, model: undefined }],
  [
    "a model since you put it off",
    { model: "ChatGPT", isLater: true },
    { step: "hello", agent, model: "ChatGPT" },
  ],
  ["its own model", { agent: own }, { step: "hello", agent: own, model: "Its own model" }],
])("with %s", (_, standing, step) => {
  expect(firstStep({ ...start, ...standing })).toEqual(step);
});

it.each([
  [0, 0, true],
  [1, 0, true],
  [2, 0, false],
  [1, 1, false],
  [0, 1, false],
])("with %i agents and %i threads, Home shows the first run: %s", (agents, threads, shows) => {
  const install = {
    agents: Array.from({ length: agents }),
    threads: Array.from({ length: threads }),
  };

  expect(isFirstRun(install)).toBe(shows);
});
