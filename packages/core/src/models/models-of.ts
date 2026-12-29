import type { Agent } from "@goodbots/domain/agent";
import type { Settings } from "@goodbots/domain/settings";
import { Array, String } from "effect";

/** The models `agent` thinks with: its own, else the install's. */
export const modelsOf = (agent: Agent, install: Settings): Array.NonEmptyReadonlyArray<string> => {
  if (agent.model === undefined) {
    return install.model;
  }

  return String.isString(agent.model) ? Array.of(agent.model) : agent.model;
};
