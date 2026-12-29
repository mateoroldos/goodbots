import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import type { Approval } from "@goodbots/domain/approval";
import type { Origins } from "@goodbots/domain/origin";
import type {
  CreateProject,
  ProjectNotFound,
  StatusChanged,
  StatusSaid,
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

/** An answer of yours that who last said a status couldn't know of. */
export interface Unheard {
  /** The latest that leaves the status open; when none does, the latest. */
  readonly answer: Approval;
  /** Whether you gave it after the status was written. If not, it was written since, by a turn that couldn't know. */
  readonly isAfterStatus: boolean;
  /**
   * Whether the turn that heard it didn't end by itself: it runs or waits, so it may still say more, or it was stopped or
   * failed, so it never will. One that ended had its chance.
   */
  readonly isOpen: boolean;
  /** The agent of a turn that heard one, when it waits for more. */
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
  /** What happened that its status may not say. Nothing while it is the one goodbots gave a new project. */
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

/** A call you decided. */
interface Answered extends ApprovalStore.Asked {
  readonly decidedAt: DateTime.Utc;
}

const isAnswered = (one: ApprovalStore.Asked): one is Answered => one.decidedAt !== undefined;

/** Whether the turn that heard it hasn't ended by itself. */
const isOpen = ({ turn }: Answered) => turn.status !== "done";

/** Whether you decided whether its turn goes on after many calls, not on the call itself. */
const isAfterMany = ({ ruledBy }: Answered) =>
  ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy);

/**
 * Your answers in `asked`, the latest first, that a status can't speak of, `said` last then and there. None is what Stop
 * denied, an answer to setting a status, or one to whether to go on after many calls.
 */
const unheardIn = (
  asked: ReadonlyArray<ApprovalStore.Asked>,
  { at, source }: StatusSaid,
): ReadonlyArray<Answered> => {
  const answered = Array.filter(asked, isAnswered);

  // "Stop here" is itself a denial. The latest comes first, so a turn keeps its first, which denies the others.
  const stoppedHere = new Map(
    Array.filterMap(answered, (one) =>
      isAfterMany(one) && one.status === "denied"
        ? Result.succeed([one.turn.id, one.decidedAt] as const)
        : Result.failVoid,
    ),
  );

  /** Whether Stop denied it in your name, once it ended the turn. */
  const isDeniedByStop = ({ turn, status, decidedAt }: Answered) => {
    const stoppedAt =
      stoppedHere.get(turn.id) ?? (turn.status === "interrupted" ? turn.updatedAt : undefined);

    return (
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
      // The turn that said it wrote it after what you answered before.
      (one.turn.id !== source?.turnId || DateTime.isGreaterThanOrEqualTo(one.decidedAt, at)),
  );
};

/** The first agent of the turns that heard one of `unheard` and wait for more. */
const waitingIn = (
  asked: ReadonlyArray<ApprovalStore.Asked>,
  unheard: ReadonlyArray<Answered>,
): Waiting | undefined => {
  const heard = new Set(Array.map(unheard, ({ turn }) => turn.id));

  const left = Array.filter(
    asked,
    ({ status, turn }) =>
      status === "pending" && Array.contains(unfinishedStatuses, turn.status) && heard.has(turn.id),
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
    const knownUntil = Effect.fnUntraced(function* ({ at, source }: StatusSaid) {
      if (source === undefined) {
        return at;
      }

      const turns = yield* threads.turns(source.threadId).pipe(Effect.orDie);
      const turn = Array.findFirst(turns, ({ id }) => id === source.turnId);

      return (yield* Effect.orDie(Effect.fromOption(turn))).createdAt;
    });

    const sinceStatus = Effect.fn("Projects.sinceStatus")(function* (projectId: ProjectId) {
      const { statusWritten, statusSaidAgain = statusWritten } = yield* store.get(projectId);

      if (statusWritten === undefined || statusSaidAgain === undefined) {
        return { unheard: undefined, ended: 0 };
      }

      const { at, source } = statusSaidAgain;
      const asked = yield* approvals.askedSince(projectId, yield* knownUntil(statusSaidAgain));
      const unheard = unheardIn(asked, statusSaidAgain);
      const named = Option.orElse(Array.findFirst(unheard, isOpen), () => Array.head(unheard));

      return {
        unheard: Option.isNone(named)
          ? undefined
          : {
              answer: yield* Effect.orDie(approvals.get(named.value.id)),
              isAfterStatus: DateTime.isGreaterThanOrEqualTo(
                named.value.decidedAt,
                statusWritten.at,
              ),
              isOpen: isOpen(named.value),
              waiting: waitingIn(asked, unheard),
            },
        ended: yield* threads.endedSince(projectId, at, source?.turnId),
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
