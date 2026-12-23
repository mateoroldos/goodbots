import type { ListedAgent } from "#lib/agents/agents.remote.ts";

interface Install {
  readonly agents: ReadonlyArray<unknown>;
  readonly threads: ReadonlyArray<unknown>;
}

/**
 * Whether Home shows the first run: until your first thread, or your second agent, as you know your way around by then.
 */
export const isFirstRun = ({ agents, threads }: Install) =>
  threads.length === 0 && agents.length < 2;

/** Where a first run is, with what you have by then. */
export type FirstStep =
  | { readonly step: "agent" }
  | { readonly step: "model"; readonly agent: ListedAgent }
  | {
      readonly step: "hello";
      readonly agent: ListedAgent;
      /** What answers, as far as goodbots knows; none when you went on without a model. */
      readonly model: string | undefined;
    };

interface Standing {
  /** Your first agent, once you made one. */
  readonly agent: ListedAgent | undefined;
  /** The install's model, once it is set up and unless its last check failed. */
  readonly model: string | undefined;
  /** Whether you went on without a model. */
  readonly isLater: boolean;
}

/** The step a first run is at. What is there says so: nothing is stored about a first run. */
export const firstStep = ({ agent, model: installs, isLater }: Standing): FirstStep => {
  if (agent === undefined) {
    return { step: "agent" };
  }

  const model = agent.hasOwnModel ? "Its own model" : installs;

  return model === undefined && !isLater
    ? { step: "model", agent }
    : { step: "hello", agent, model };
};
