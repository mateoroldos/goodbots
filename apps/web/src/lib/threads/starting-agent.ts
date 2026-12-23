interface Candidates {
  readonly agents: ReadonlyArray<{ readonly id: string }>;
  /** The agent whose page you are on. */
  readonly pageOf?: string | undefined;
  /** The agent of the words you are writing. */
  readonly writingTo: string | undefined;
  /** Newest first: those of the project, on a project's page. */
  readonly threads: ReadonlyArray<{ readonly agentId: string }>;
}

/**
 * The agent a new thread starts with, until you choose another: the one whose page you are on, else the one
 * you are writing to, else your newest thread's, else the first. One that is gone doesn't count.
 */
export const startingAgent = ({ agents, writingTo, pageOf, threads }: Candidates) =>
  [pageOf, writingTo, ...threads.map(({ agentId }) => agentId)].find((agentId) =>
    agents.some(({ id }) => id === agentId),
  ) ?? agents[0]?.id;
