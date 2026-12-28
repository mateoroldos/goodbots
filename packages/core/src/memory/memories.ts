import { ActivityId, Actor } from "@goodbots/domain/activity";
import { Memory, MemoryId } from "@goodbots/domain/memory";
import type { MemoryNotFound, MemorySource } from "@goodbots/domain/memory";
import type { MemoryState } from "@goodbots/domain/memory-version";
import type { Origins } from "@goodbots/domain/origin";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import { Array, Context, DateTime, Effect, Layer, Option } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { MemoryStore } from "./memory-store.ts";

export interface Interface {
  /**
   * Keeps `text` for the threads of `projectId`, or for every thread without one, recorded as `actor`'s activity.
   * `source` is the turn it was said in, when it was said in one, and `origins` the outside text that may be behind it.
   * A text that project, or the global memories, holds
   * word for word is kept once: the memory that holds it answers, which may be a global one for a project's text.
   * A forgotten memory doesn't count: its text is kept again, as a memory of its own with this source.
   */
  readonly remember: (
    text: Memory["text"],
    projectId: ProjectId | undefined,
    origins: Origins | undefined,
    source: MemorySource | undefined,
    actor: Actor,
  ) => Effect.Effect<Memory, ProjectNotFound>;
  /**
   * Keeps what you wrote for the threads of `projectId`, or for every thread without one, recorded as your activity. No
   * outside text is behind it. One kept already with the same words becomes yours, and so loses its outside text.
   */
  readonly write: (
    text: Memory["text"],
    projectId: ProjectId | undefined,
  ) => Effect.Effect<Memory, ProjectNotFound>;
  /**
   * Gives a memory the text you wrote, which makes it yours: the outside text behind the old one goes, as a new version
   * recorded as your activity. One forgotten meanwhile is back. Answers it.
   */
  readonly edit: (
    memoryId: MemoryId,
    text: Memory["text"],
  ) => Effect.Effect<Memory, MemoryNotFound>;
  /** Marks a memory forgotten, so no thread reads it, recorded as `actor`'s activity. Answers it. */
  readonly forget: (memoryId: MemoryId, actor: Actor) => Effect.Effect<Memory, MemoryNotFound>;
  /** Brings a forgotten memory back, which undoes a forget, recorded as `actor`'s activity. Answers it. */
  readonly unforget: (memoryId: MemoryId, actor: Actor) => Effect.Effect<Memory, MemoryNotFound>;
  /**
   * Keeps your word that a memory is correct, so the outside text behind it marks no thread it is given to, or takes
   * that back, recorded as your activity: no tool of an agent gives it. Answers it.
   */
  readonly check: (memoryId: MemoryId, isCorrect: boolean) => Effect.Effect<Memory, MemoryNotFound>;
  /** What a thread reads: the memories of its project, when it is in one, and the global ones, without the forgotten. Oldest first. */
  readonly readableIn: (projectId: ProjectId | undefined) => Effect.Effect<ReadonlyArray<Memory>>;
  /** Everything remembered, in any project or in none, without the forgotten: as it reads, with who wrote it. The last remembered first. */
  readonly remembered: Effect.Effect<ReadonlyArray<MemoryState>>;
  /** Everything forgotten, which `unforget` brings back, as it reads. The last forgotten first. */
  readonly forgotten: Effect.Effect<ReadonlyArray<MemoryState>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Memories") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* MemoryStore.Service;
    const random = yield* SecureRandom;

    const attributed = Effect.fnUntraced(function* (actor: Actor) {
      return { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
    });

    /** The memory that holds `text` word for word among those a thread of `projectId` reads. */
    const holding = (text: Memory["text"], projectId: ProjectId | undefined) =>
      Effect.map(
        store.readableIn(projectId),
        Array.findFirst((memory) => memory.text === text),
      );

    const remember = Effect.fn("Memories.remember")(function* (
      text: Memory["text"],
      projectId: ProjectId | undefined,
      origins: Origins | undefined,
      source: MemorySource | undefined,
      actor: Actor,
    ) {
      // A global memory with this text already serves the project's threads.
      const held = yield* holding(text, projectId);

      if (Option.isSome(held)) {
        return held.value;
      }

      const now = yield* DateTime.now;

      const memory = Memory.make({
        id: MemoryId.fromUuid(yield* random.uuidV7()),
        text,
        createdAt: now,
        updatedAt: now,
        ...(projectId !== undefined && { projectId }),
        ...(origins !== undefined && { origins }),
      });

      yield* store.remember(memory, source, yield* attributed(actor));

      return memory;
    });

    const you = Actor.cases.You.make({});

    const edit = Effect.fn("Memories.edit")(function* (memoryId: MemoryId, text: Memory["text"]) {
      const edited = yield* store.edit(memoryId, text, yield* attributed(you));

      // Forgotten while you wrote: what you just wrote is for agents to read.
      return edited.forgottenAt === undefined
        ? edited
        : yield* store.unforget(memoryId, yield* attributed(you));
    });

    const write = Effect.fn("Memories.write")(function* (
      text: Memory["text"],
      projectId: ProjectId | undefined,
    ) {
      const held = yield* holding(text, projectId);

      if (Option.isSome(held) && held.value.origins !== undefined) {
        // Deleted since it was read: what you wrote is kept as a memory of its own.
        return yield* edit(held.value.id, text).pipe(
          Effect.catchTag("MemoryNotFound", () =>
            remember(text, projectId, undefined, undefined, you),
          ),
        );
      }

      return yield* remember(text, projectId, undefined, undefined, you);
    });

    const forget = Effect.fn("Memories.forget")(function* (memoryId: MemoryId, actor: Actor) {
      return yield* store.forget(memoryId, yield* attributed(actor));
    });

    const unforget = Effect.fn("Memories.unforget")(function* (memoryId: MemoryId, actor: Actor) {
      return yield* store.unforget(memoryId, yield* attributed(actor));
    });

    const check = Effect.fn("Memories.check")(function* (memoryId: MemoryId, isCorrect: boolean) {
      return yield* store.check(memoryId, isCorrect, yield* attributed(you));
    });

    return Service.of({
      remember,
      write,
      edit,
      forget,
      unforget,
      check,
      readableIn: store.readableIn,
      remembered: store.remembered,
      forgotten: store.forgotten,
    });
  }),
);

export * as Memories from "./memories.ts";
