import type { Actor } from "@goodbots/domain/activity";
import { ActivityId } from "@goodbots/domain/activity";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { TaskNotFound } from "@goodbots/domain/task";
import { Task, TaskId } from "@goodbots/domain/task";
import type { TurnId } from "@goodbots/domain/turn";
import { Context, DateTime, Effect, Equal, Layer, Option, Struct } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "./project-store.ts";

/**
 * The tasks on a project's Board. Each change is recorded as the activity of its `actor`, and one an agent makes names
 * its `turnId`, for the turn to show and `undo`.
 */
export interface Interface {
  /** Those removed too, oldest first. */
  readonly list: (projectId: ProjectId) => Effect.Effect<ReadonlyArray<Task>>;
  /** Adds one to do. */
  readonly add: (
    input: Pick<Task, "projectId" | "title" | "origins">,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Task, ProjectNotFound>;
  /** Gives it another title, with the outside text behind that one. A removed one stays as it is. */
  readonly rename: (
    taskId: TaskId,
    wording: Pick<Task, "title" | "origins">,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Task, TaskNotFound>;
  /** Moves it to another stage. A removed one stays as it is. */
  readonly move: (
    taskId: TaskId,
    stage: Task["stage"],
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Task, TaskNotFound>;
  /** Takes it off the Board. One that is off already stays as it is. */
  readonly remove: (
    taskId: TaskId,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Task, TaskNotFound>;
  /** Puts a removed one back where it was. One that is there already stays as it is. */
  readonly bringBack: (taskId: TaskId, actor: Actor) => Effect.Effect<Task, TaskNotFound>;
  /** Takes back all the turn `turnId` did to it, and says whether it did. One that anyone else changed since stays as it is. */
  readonly undo: (
    taskId: TaskId,
    turnId: TurnId,
    actor: Actor,
  ) => Effect.Effect<{ readonly task: Task; readonly isUndone: boolean }, TaskNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Tasks") {}

/** What a change can give `task`. */
const changeable = (task: Task) => Struct.pick(task, ["title", "origins", "stage"]);

/** What `undo` needs once the turn `turnId` changes `held`: a turn's later changes keep what its first one found. */
const undoFrom = (held: Task, turnId: TurnId): NonNullable<Task["undo"]> =>
  held.undo?.turnId === turnId ? held.undo : { turnId, to: changeable(held) };

/** `held` as `turnId` changes it, or without a turn as you do. */
const changedBy = (held: Task, turnId: TurnId | undefined) => ({
  ...Struct.omit(held, ["undo"]),
  ...(turnId !== undefined && { undo: undoFrom(held, turnId) }),
});

/** `to` with nothing to undo when it is what it was before its turn. */
const settled = (to: Task) =>
  to.undo?.to !== undefined && Equal.equals(changeable(to), to.undo.to)
    ? Struct.omit(to, ["undo"])
    : to;

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProjectStore.Service;
    const random = yield* SecureRandom;

    const attributed = Effect.fnUntraced(function* (actor: Actor) {
      return { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
    });

    const add = Effect.fn("Tasks.add")(function* (
      input: Pick<Task, "projectId" | "title" | "origins">,
      actor: Actor,
      turnId?: TurnId,
    ) {
      const now = yield* DateTime.now;

      const task = Task.make({
        ...input,
        id: TaskId.fromUuid(yield* random.uuidV7()),
        stage: "todo",
        movedAt: now,
        createdAt: now,
        ...(turnId !== undefined && { undo: { turnId } }),
      });

      yield* store.addTask(task, yield* attributed(actor));

      return task;
    });

    const rename = Effect.fn("Tasks.rename")(function* (
      taskId: TaskId,
      wording: Pick<Task, "title" | "origins">,
      actor: Actor,
      turnId?: TurnId,
    ) {
      return yield* store.changeTask(
        taskId,
        (held) =>
          held.removedAt !== undefined || held.title === wording.title
            ? Option.none()
            : Option.some({
                to: settled({ ...Struct.omit(changedBy(held, turnId), ["origins"]), ...wording }),
                change: "renamed",
              }),
        yield* attributed(actor),
      );
    });

    const move = Effect.fn("Tasks.move")(function* (
      taskId: TaskId,
      stage: Task["stage"],
      actor: Actor,
      turnId?: TurnId,
    ) {
      const movedAt = yield* DateTime.now;

      return yield* store.changeTask(
        taskId,
        (held) =>
          held.removedAt !== undefined || held.stage === stage
            ? Option.none()
            : Option.some({
                to: settled({ ...changedBy(held, turnId), stage, movedAt }),
                change: "moved",
              }),
        yield* attributed(actor),
      );
    });

    const remove = Effect.fn("Tasks.remove")(function* (
      taskId: TaskId,
      actor: Actor,
      turnId?: TurnId,
    ) {
      const removedAt = yield* DateTime.now;

      return yield* store.changeTask(
        taskId,
        (held) => {
          if (held.removedAt !== undefined) {
            return Option.none();
          }

          const { undo, ...to } = changedBy(held, turnId);

          // One the same turn added is as if it never was.
          return Option.some({
            to: { ...to, removedAt, ...(undo?.to !== undefined && { undo }) },
            change: "removed",
          });
        },
        yield* attributed(actor),
      );
    });

    const bringBack = Effect.fn("Tasks.bringBack")(function* (taskId: TaskId, actor: Actor) {
      return yield* store.changeTask(
        taskId,
        (held) =>
          held.removedAt === undefined
            ? Option.none()
            : Option.some({ to: Struct.omit(held, ["undo", "removedAt"]), change: "broughtBack" }),
        yield* attributed(actor),
      );
    });

    const undo = Effect.fn("Tasks.undo")(function* (taskId: TaskId, turnId: TurnId, actor: Actor) {
      const now = yield* DateTime.now;

      let isUndone = false;

      const task = yield* store.changeTask(
        taskId,
        (held) => {
          if (held.undo?.turnId !== turnId) {
            return Option.none();
          }

          isUndone = true;

          const { to } = held.undo;

          return Option.some(
            to === undefined
              ? { to: { ...Struct.omit(held, ["undo"]), removedAt: now }, change: "removed" }
              : {
                  to: {
                    ...Struct.omit(held, ["undo", "removedAt", "origins"]),
                    ...to,
                    ...(to.stage !== held.stage && { movedAt: now }),
                  },
                  change: "undone",
                },
          );
        },
        yield* attributed(actor),
      );

      return { task, isUndone };
    });

    return Service.of({ list: store.tasks, add, rename, move, remove, bringBack, undo });
  }),
);

export * as Tasks from "./tasks.ts";
