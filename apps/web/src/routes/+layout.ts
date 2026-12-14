import { fetchData } from "#lib/api/client.ts";
import { Effect } from "effect";
import type { LayoutLoad } from "./$types";

export const ssr = false;

export const load: LayoutLoad = ({ depends }) => {
  depends("api:threads");

  return fetchData((api) =>
    Effect.all(
      { projects: api.projects.list(), agents: api.agents.list(), threads: api.threads.list() },
      { concurrency: "unbounded" },
    ),
  );
};
