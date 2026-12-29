import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { Origins } from "@goodbots/domain/origin";
import type {
  CreateProject,
  ProjectNotFound,
  StatusChanged,
  StatusSaid,
} from "@goodbots/domain/project";
import { Project, ProjectId } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import type { TurnId } from "@goodbots/domain/turn";
import { Trigger, unfinishedStatuses } from "@goodbots/domain/turn";
import { Array, Context, DateTime, Effect, Layer, Option, Result } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ApprovalStore } from "../approvals/approval-store.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { ProjectStore } from "./project-store.ts";

/** The name of the tool an agent sets a status with. */
export const statusTool = "SetProjectStatus";

/** An agent that goes on once you decide the `left` calls its turn still waits for. */
export interface Waiting {
  readonly agentId: AgentId;
  readonly left: number;
}

/** Answers of yours that who last said a status couldn't know of. */
export interface Unheard {
  /** Whether you gave one after the status was written. If not, it was written since, by a turn that couldn't know. */
  readonly isAfterStatus: boolean;
  /** The agent of a turn that had one of them, when it waits for more. */
  readonly waiting: Waiting | undefined;
}

/** What happened that a project's status may not say. */
export interface Since {
  readonly unheard: Unheard | undefined;
  /** How many threads ended since it was last said, but for the turn that said it and the runs you wrote nothing in. */
  readonly ended: number;
}

/** The project's threads where an agent works, and those where one failed. */
export interface Work {
  /** A turn runs or is about to, the first to start first. One that waits on you isn't here. */
  readonly working: ReadonlyArray<ThreadStore.LastTurn>;
  /**
   * Its last turn failed, the newest first. It leaves once the thread goes on, once the schedule it is a run of has
   * run again, and after a week: one you gave up on would stay for good.
   */
  readonly failed: ReadonlyArray<ThreadStore.LastTurn>;
}

export interface Interface {
  /** Creates it with a first status that says nothing is done yet, recorded as your activity. */
  readonly create: (input: CreateProject) => Effect.Effect<Project>;
  readonly get: (projectId: ProjectId) => Effect.Effect<Project, ProjectNotFound>;
  /** Oldest first. */
  readonly list: Effect.Effect<ReadonlyArray<Project>>;
  /**
   * Sets the one sentence that says where it stands, recorded as `actor`'s activity. `origins` are the outside text
   * that may be behind it, and `written` when and in which turn, or now in none. The words it has already stay as
   * they were written, and are recorded as said again. Answers the project.
   */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    origins: Origins | undefined,
    written: Omit<StatusSaid, "by"> | undefined,
    actor: Actor,
  ) => Effect.Effect<Project, ProjectNotFound>;
  /**
   * Keeps your word that its status is correct, so the outside text behind it marks no thread it is given to, or takes
   * that back, recorded as your activity: no tool of an agent gives it. `status` is the one you read: when an agent
   * has set another since, it fails. Answers the project.
   */
  readonly checkStatus: (
    projectId: ProjectId,
    status: string,
    isCorrect: boolean,
  ) => Effect.Effect<Project, ProjectNotFound | StatusChanged>;
  /** What happened that its status may not say. */
  readonly sinceStatus: (projectId: ProjectId) => Effect.Effect<Since, ProjectNotFound>;
  /** What its agents do now, and what failed, in every thread of it: runs of schedules too. */
  readonly work: (projectId: ProjectId) => Effect.Effect<Work>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Projects") {}

/** Whether a later run of the same schedule took the place of a failed one you wrote nothing in since. */
const isRunAgain = (
  { thread, turn }: ThreadStore.LastTurn,
  others: ReadonlyArray<ThreadStore.LastTurn>,
) =>
  Trigger.guards.Schedule(turn.trigger) &&
  Array.some(
    others,
    (other) =>
      other.thread.scheduleId === thread.scheduleId &&
      DateTime.isGreaterThan(other.thread.createdAt, thread.createdAt),
  );

/** A status as far as who could know what goes: when it was said, and in which turn, when in one. */
type Said = Pick<StatusSaid, "at" | "source">;

/** Whether you decided whether its turn goes on after many calls, not on the call itself. */
const isAfterMany = ({ ruledBy }: ApprovalStore.Asked) =>
  ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy);

/** Whether Stop denied it in your name: once it ended the turn, or once you chose "Stop here", itself a denial. */
const isDeniedByStop = (
  { turn, status, decidedAt }: ApprovalStore.Asked,
  stoppedHere: ReadonlyMap<TurnId, DateTime.Utc>,
) => {
  const stoppedAt =
    stoppedHere.get(turn.id) ?? (turn.status === "interrupted" ? turn.updatedAt : undefined);

  return (
    status === "denied" &&
    decidedAt !== undefined &&
    stoppedAt !== undefined &&
    DateTime.isGreaterThanOrEqualTo(decidedAt, stoppedAt)
  );
};

/**
 * Your answers in `asked`, the latest first, that a status can't speak of, `said` last then and there. None is what Stop
 * denied, an answer to setting a status, or one to whether to go on after many calls.
 */
const unheardIn = (asked: ReadonlyArray<ApprovalStore.Asked>, { at, source }: Said) => {
  // The latest comes first, so a turn keeps its first: that one denies the others.
  const stoppedHere = new Map(
    Array.filterMap(asked, (one) =>
      isAfterMany(one) && one.status === "denied" && one.decidedAt !== undefined
        ? Result.succeed([one.turn.id, one.decidedAt] as const)
        : Result.failVoid,
    ),
  );

  return Array.filter(
    asked,
    (one) =>
      one.decidedAt !== undefined &&
      one.tool !== statusTool &&
      !isAfterMany(one) &&
      !isDeniedByStop(one, stoppedHere) &&
      // The turn that said it wrote it after what you answered before.
      (one.turn.id !== source?.turnId || DateTime.isGreaterThanOrEqualTo(one.decidedAt, at)),
  );
};

/** The first agent of the turns that had an answer in `unheard` and wait for more. */
const waitingIn = (
  asked: ReadonlyArray<ApprovalStore.Asked>,
  unheard: ReadonlyArray<ApprovalStore.Asked>,
): Waiting | undefined => {
  const turns = new Set(
    Array.filterMap(unheard, ({ turn }) =>
      Array.contains(unfinishedStatuses, turn.status) ? Result.succeed(turn.id) : Result.failVoid,
    ),
  );

  const left = Array.filter(
    asked,
    ({ status, turn }) => status === "pending" && turns.has(turn.id),
  );

  return Option.getOrUndefined(
    Option.map(Array.head(left), ({ agentId, turn }) => ({
      agentId,
      left: Array.countBy(left, (other) => other.turn.id === turn.id),
    })),
  );
};

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProjectStore.Service;
    const approvals = yield* ApprovalStore.Service;
    const threads = yield* ThreadStore.Service;
    const random = yield* SecureRandom;

    const create = Effect.fn("Projects.create")(function* (input: CreateProject) {
      const project = Project.make({
        ...input,
        id: ProjectId.fromUuid(yield* random.uuidV7()),
        status: "Not started.",
        createdAt: yield* DateTime.now,
      });

      yield* store.add(project, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });

      return project;
    });

    const setStatus = Effect.fn("Projects.setStatus")(function* (
      projectId: ProjectId,
      status: string,
      origins: Origins | undefined,
      written: Omit<StatusSaid, "by"> | undefined,
      actor: Actor,
    ) {
      return yield* store.setStatus(projectId, status, origins, written, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor,
      });
    });

    const checkStatus = Effect.fn("Projects.checkStatus")(function* (
      projectId: ProjectId,
      status: string,
      isCorrect: boolean,
    ) {
      return yield* store.checkStatus(projectId, status, isCorrect, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });
    });

    /**
     * Until when who said a status could know what you answered: a turn, until it started. Of any other writer nothing is
     * known, so until it was said.
     */
    const knownUntil = Effect.fnUntraced(function* ({ at, source }: Said) {
      if (source === undefined) {
        return at;
      }

      const turns = yield* threads.turns(source.threadId).pipe(Effect.orDie);
      const turn = Array.findFirst(turns, ({ id }) => id === source.turnId);

      return (yield* Effect.orDie(Effect.fromOption(turn))).createdAt;
    });

    const sinceStatus = Effect.fn("Projects.sinceStatus")(function* (projectId: ProjectId) {
      const { createdAt, statusWritten, statusSaidAgain } = yield* store.get(projectId);

      const said: Said = statusSaidAgain ?? statusWritten ?? { at: createdAt };

      const asked = yield* approvals.askedSince(projectId, yield* knownUntil(said));
      const unheard = unheardIn(asked, said);

      return {
        unheard: Option.getOrUndefined(
          Option.map(
            Option.flatMapNullishOr(Array.head(unheard), ({ decidedAt }) => decidedAt),
            (latestAt) => ({
              isAfterStatus: DateTime.isGreaterThanOrEqualTo(
                latestAt,
                statusWritten?.at ?? createdAt,
              ),
              waiting: waitingIn(asked, unheard),
            }),
          ),
        ),
        ended: yield* threads.endedSince(projectId, said.at, said.source?.turnId),
      };
    });

    const work = Effect.fn("Projects.work")(function* (projectId: ProjectId) {
      const last = yield* threads.lastTurns(
        projectId,
        DateTime.subtract(yield* DateTime.now, { days: 7 }),
      );

      return {
        working: Array.filter(
          last,
          ({ turn: { status } }) => status === "queued" || status === "running",
        ),
        failed: Array.reverse(
          Array.filter(last, (one) => one.turn.status === "failed" && !isRunAgain(one, last)),
        ),
      };
    });

    return Service.of({
      create,
      get: store.get,
      list: store.list,
      setStatus,
      checkStatus,
      sinceStatus,
      work,
    });
  }),
);

export * as Projects from "./projects.ts";
