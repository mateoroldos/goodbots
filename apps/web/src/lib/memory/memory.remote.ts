import { query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Array, DateTime, Effect } from "effect";
import { actorName } from "#lib/agents/actor-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** One thing remembered, as the page shows it. */
export interface MemoryView {
  readonly id: string;
  readonly text: string;
  /** The project whose threads read it. Without one, every thread does. */
  readonly project: { readonly id: string; readonly title: string } | undefined;
  /** Who made it say this, and when. */
  readonly who: string;
  readonly at: string;
  /** The turn that wrote it held text from the web, which may have asked for it. */
  readonly isFromWeb: boolean;
}

/** Everything your agents remember, the last written first. */
export const listMemories = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const [remembered, agents, projects] = yield* Effect.all([
        Memories.Service.use((memories) => memories.remembered),
        Agents.Service.use((agents) => agents.list),
        Projects.Service.use((projects) => projects.list),
      ]);

      return Array.map(remembered, ({ memoryId, text, projectId, author, source, createdAt }) => {
        const project = projects.find(({ id }) => id === projectId);

        return {
          id: memoryId,
          text: readable(text),
          project: project && { id: project.id, title: readable(project.title) },
          who: readable(actorName(agents, author)),
          at: DateTime.formatIso(createdAt),
          isFromWeb: source?.fromWeb !== undefined,
        } satisfies MemoryView;
      });
    }),
  ),
);
