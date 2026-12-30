import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { Approval, Decision } from "@goodbots/domain/approval";
import type { Origins } from "@goodbots/domain/origin";
import type {
  CreateProject,
  ProjectNotFound,
  StatusChanged,
  StatusWriting,
  TaskLayout,
} from "@goodbots/domain/project";
import { Project, ProjectId } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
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

/**
 * An answer of yours that neither the first nor the last who wrote a status knew of: the latest unsettled one or, when
 * none is, the latest.
 */
export interface Missed {
  readonly approval: Approval;
  readonly decision: Decision;
  /** Whether you gave it after the status was last written. If not, it was written since, by a turn that couldn't know. */
  readonly isAfterStatus: boolean;
  /**
   * Whether neither the turn that heard it nor a later one of its thread ended by itself: it runs or waits, so it may
   * still say more, or it was stopped or failed. One that ended had its chance. Of an agent goodbots doesn't run nothing
   * is known, so it settles at once.
   */
  readonly isUnsettled: boolean;
  /** The agent of a turn that heard one, when it waits for more. */
  readonly waiting: Waiting | undefined;
}

/** What happened that a project's status may not say. */
export interface Since {
  readonly missed: Missed | undefined;
  /** How many threads finished since it was last written, but for the turn that wrote it and the runs you wrote nothing in. */
  readonly finishedThreads: number;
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
   * Sets the one sentence that says where it stands, recorded as the activity of its writer. `origins` are the outside text
   * that may be behind it. The words it has already keep who wrote them first, and are recorded as set again. Answers
   * the project.
   */
  readonly setStatus: (
    projectId: ProjectId,
    status: string,
    origins: Origins | undefined,
    writing: StatusWriting,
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
  /** Keeps how its tasks stand on its Board. */
  readonly setTaskLayout: (
    projectId: ProjectId,
    layout: TaskLayout,
  ) => Effect.Effect<void, ProjectNotFound>;
  /** What happened that the status of `project` may not say. Nothing while it is the one goodbots gave a new project. */
  readonly sinceStatus: (project: Project) => Effect.Effect<Since>;
  /** What its agents do now, and what failed, in every thread of it: runs of schedules too. */
  readonly work: (projectId: ProjectId) => Effect.Effect<Work>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Projects") {}

/** Whether a later run of the same schedule took the place of a failed one you wrote nothing in since. */
const hasLaterRun = (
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

/** The turn a status was written in, when goodbots knows it. */
const turnOf = (writing: StatusWriting) => ("turnId" in writing ? writing.turnId : undefined);

/** A call you decided. */
interface Answered extends ApprovalStore.Summary {
  readonly status: Decision;
  readonly decidedAt: DateTime.Utc;
}

const isAnswered = (one: ApprovalStore.Summary): one is Answered => one.decidedAt !== undefined;

/** Whether its thread hasn't ended a turn by itself since you answered. */
const isUnsettled = ({ turn, wentOn }: Answered) =>
  turn !== undefined && turn.status !== "done" && !wentOn;

/** Whether you decided whether its turn goes on after many calls, not on the call itself. */
const isAfterMany = ({ ruledBy }: Answered) =>
  ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy);

/**
 * Your answers in `asked`, the latest first, that none of the `writings` of a status could know of. None is what Stop
 * denied, an answer to setting a status, or one to whether to go on after many calls.
 */
const missedIn = (
  asked: ReadonlyArray<ApprovalStore.Summary>,
  writings: ReadonlyArray<StatusWriting>,
): ReadonlyArray<Answered> => {
  const answered = Array.filter(asked, isAnswered);

  // "Stop here" is itself a denial. The latest comes first, so a turn keeps its first, which denies the others.
  const stoppedHere = new Map(
    Array.filterMap(answered, (one) =>
      isAfterMany(one) && one.status === "denied"
        ? Result.succeed([one.turn?.id, one.decidedAt] as const)
        : Result.failVoid,
    ),
  );

  /** Whether Stop denied it in your name, once it ended the turn. */
  const isDeniedByStop = ({ turn, status, decidedAt }: Answered) => {
    const stoppedAt =
      stoppedHere.get(turn?.id) ?? (turn?.status === "interrupted" ? turn.updatedAt : undefined);

    return (
      turn !== undefined &&
      status === "denied" &&
      stoppedAt !== undefined &&
      DateTime.isGreaterThanOrEqualTo(decidedAt, stoppedAt)
    );
  };

  return Array.filter(
    answered,
    (one) =>
      one.tool !== statusTool &&
      !isAfterMany(one) &&
      !isDeniedByStop(one) &&
      // A turn that wrote it knew what you had answered it.
      Array.every(
        writings,
        (writing) =>
          one.turn?.id !== turnOf(writing) ||
          DateTime.isGreaterThanOrEqualTo(one.decidedAt, writing.at),
      ),
  );
};

/** The first agent of the turns that heard one of `missed` and wait for more. */
const waitingIn = (
  asked: ReadonlyArray<ApprovalStore.Summary>,
  missed: ReadonlyArray<Answered>,
): Waiting | undefined => {
  const heard = new Set(Array.map(missed, ({ turn }) => turn?.id));

  const left = Array.filterMap(asked, ({ status, turn }) =>
    status === "pending" &&
    turn !== undefined &&
    Array.contains(unfinishedStatuses, turn.status) &&
    heard.has(turn.id)
      ? Result.succeed(turn)
      : Result.failVoid,
  );

  return Option.getOrUndefined(
    Option.map(Array.head(left), ({ id, agentId }) => ({
      agentId,
      left: Array.countBy(left, (other) => other.id === id),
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
      writing: StatusWriting,
    ) {
      const activityId = ActivityId.fromUuid(yield* random.uuidV7());

      return yield* store.setStatus(projectId, status, origins, writing, activityId);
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
     * Until when whoever wrote a status could know what you answered: a turn of yours, until it started. Of any other
     * writer nothing is known, so until it was written.
     */
    const knownUntil = Effect.fnUntraced(function* (writing: StatusWriting) {
      if (!("turnId" in writing)) {
        return writing.at;
      }

      const turns = yield* threads.turns(writing.threadId).pipe(Effect.orDie);
      const turn = Array.findFirst(turns, ({ id }) => id === writing.turnId);

      return (yield* Effect.orDie(Effect.fromOption(turn))).createdAt;
    });

    const sinceStatus = Effect.fn("Projects.sinceStatus")(function* ({
      id,
      statusWritten,
    }: Project) {
      if (statusWritten === undefined) {
        return { missed: undefined, finishedThreads: 0 };
      }

      const { first, again: last = first } = statusWritten;
      const known = yield* Effect.all([knownUntil(first), knownUntil(last)]);
      const asked = yield* approvals.pendingOrDecidedSince(id, Array.max(known, DateTime.Order));
      const missed = missedIn(asked, [first, last]);
      const named = Option.orElse(Array.findFirst(missed, isUnsettled), () => Array.head(missed));

      return {
        missed: Option.isNone(named)
          ? undefined
          : {
              approval: yield* Effect.orDie(approvals.get(named.value.id)),
              decision: named.value.status,
              isAfterStatus: DateTime.isGreaterThanOrEqualTo(named.value.decidedAt, last.at),
              isUnsettled: isUnsettled(named.value),
              waiting: waitingIn(asked, missed),
            },
        finishedThreads: yield* threads.countFinishedSince(id, last.at, turnOf(last)),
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
          Array.filter(last, (one) => one.turn.status === "failed" && !hasLaterRun(one, last)),
        ),
      };
    });

    return Service.of({
      create,
      get: store.get,
      setTaskLayout: store.setTaskLayout,
      list: store.list,
      setStatus,
      checkStatus,
      sinceStatus,
      work,
    });
  }),
);

export * as Projects from "./projects.ts";
