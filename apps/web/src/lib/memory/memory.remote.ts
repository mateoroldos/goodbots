import { error } from "@sveltejs/kit";
import { command, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Actor } from "@goodbots/domain/activity";
import { MemoryId } from "@goodbots/domain/memory";
import type { MemoryState } from "@goodbots/domain/memory-version";
import { Array, DateTime, Effect, Schema } from "effect";
import { actorName } from "#lib/agents/actor-name.ts";
import { memoryOutside } from "#lib/outside/outside-view.ts";
import type { OutsideView } from "#lib/outside/outside-view.ts";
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
  /** The outside text that may be behind it, when its thread held any. */
  readonly outside: OutsideView | undefined;
  /** The turn it was said in, when it was said in one. */
  readonly turnId: string | undefined;
  /** You said it is correct. */
  readonly isChecked: boolean;
}

/** Each as the page shows it. */
const viewed = Effect.fnUntraced(function* (states: ReadonlyArray<MemoryState>) {
  const [agents, projects] = yield* Effect.all([
    Agents.Service.use((agents) => agents.list),
    Projects.Service.use((projects) => projects.list),
  ]);

  return Array.map(
    states,
    ({ memoryId, text, projectId, author, origins, source, checkedAt, createdAt }) => {
      const project = projects.find(({ id }) => id === projectId);
      const who = readable(actorName(agents, author));

      return {
        id: memoryId,
        text: readable(text),
        project: project && { id: project.id, title: readable(project.title) },
        who,
        at: DateTime.formatIso(createdAt),
        outside: origins && memoryOutside(who, origins),
        turnId: source?.turnId,
        isChecked: checkedAt !== undefined,
      } satisfies MemoryView;
    },
  );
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

/** Keeps your word that a memory is correct, or takes that back. */
export const checkMemory = command(
  Schema.toStandardSchemaV1(Schema.Struct({ memoryId: MemoryId, isCorrect: Schema.Boolean })),
  ({ memoryId, isCorrect }) =>
    CoreRuntime.run(
      Memories.Service.use((memories) => memories.check(memoryId, isCorrect)),
      gone,
    ).then(refreshed),
);
