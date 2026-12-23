import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Actor } from "@goodbots/domain/activity";
import { MemoryId } from "@goodbots/domain/memory";
import type { MemoryVersion } from "@goodbots/domain/memory-version";
import { Array, DateTime, Effect, Schema } from "effect";
import { actorName } from "#lib/agents/actor-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** One thing remembered, as the page shows it. */
export interface MemoryView {
  readonly id: MemoryId;
  readonly text: string;
  /** The project whose threads read it. Without one, every thread does. */
  readonly project: { readonly id: string; readonly title: string } | undefined;
  /** Who made it say this, and when. */
  readonly who: string;
  readonly at: string;
  /** The turn that wrote it held text from outside goodbots, which may have asked for it. */
  readonly isAfterOutside: boolean;
}

/** Each as the page shows it. */
const viewed = Effect.fnUntraced(function* (states: ReadonlyArray<MemoryVersion>) {
  const [agents, projects] = yield* Effect.all([
    Agents.Service.use((agents) => agents.list),
    Projects.Service.use((projects) => projects.list),
  ]);

  return Array.map(states, ({ memoryId, text, projectId, author, source, createdAt }) => {
    const project = projects.find(({ id }) => id === projectId);

    return {
      id: memoryId,
      text: readable(text),
      project: project && { id: project.id, title: readable(project.title) },
      who: readable(actorName(agents, author)),
      at: DateTime.formatIso(createdAt),
      isAfterOutside: source?.afterOutside !== undefined,
    } satisfies MemoryView;
  });
});

/** Everything your agents remember, the last written first. */
export const listMemories = query(() =>
  CoreRuntime.run(
    Memories.Service.use((memories) => memories.remembered).pipe(Effect.flatMap(viewed)),
  ),
);

/** Everything forgotten, the last forgotten first. */
export const listForgotten = query(() =>
  CoreRuntime.run(
    Memories.Service.use((memories) => memories.forgotten).pipe(Effect.flatMap(viewed)),
  ),
);

const refreshed = () => Promise.all([listMemories().refresh(), listForgotten().refresh()]);

const gone = () => error(404, "This memory was deleted.");

/** Hides a memory from every thread, as you. */
export const forgetMemory = command(Schema.toStandardSchemaV1(MemoryId), (memoryId) =>
  CoreRuntime.run(
    Memories.Service.use((memories) => memories.forget(memoryId, Actor.cases.You.make({}))),
    gone,
  ).then(refreshed),
);

/** Brings a forgotten memory back, as you. */
export const unforgetMemory = command(Schema.toStandardSchemaV1(MemoryId), (memoryId) =>
  CoreRuntime.run(
    Memories.Service.use((memories) => memories.unforget(memoryId, Actor.cases.You.make({}))),
    gone,
  ).then(refreshed),
);
