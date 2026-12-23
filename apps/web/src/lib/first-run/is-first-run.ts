interface Install {
  readonly agents: ReadonlyArray<unknown>;
  readonly threads: ReadonlyArray<unknown>;
}

/**
 * Whether Home shows the first run: until your first thread, or your second agent, as you know your way around by then.
 * What is there says so: nothing is stored about a first run.
 */
export const isFirstRun = ({ agents, threads }: Install) =>
  threads.length === 0 && agents.length < 2;
