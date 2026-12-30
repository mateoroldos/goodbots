import {
  ActivityId,
  agentRestored,
  WorkspaceSave,
  workspaceSaved,
} from "@goodbots/domain/activity";
import type { Actor } from "@goodbots/domain/activity";
import type { AgentDraft, AgentIdTaken, AgentNotFound } from "@goodbots/domain/agent";
import { AgentChanged, AgentId, agentIdOf } from "@goodbots/domain/agent";
import type {
  AddressNotPublic,
  AddressUnknown,
  ConnectionEdit,
  ConnectionId,
  ConnectionIdTaken,
  ConnectionNotFound,
  WebReach,
} from "@goodbots/domain/connection";
import type { RuleChange } from "@goodbots/domain/rule";
import type { CommitId } from "@goodbots/domain/thread";
import type { SaveRefused } from "@goodbots/domain/version";
import { VersionNotFound } from "@goodbots/domain/version";
import { Array, Context, DateTime, Effect, Equal, Layer, Option, Record, Semaphore } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Agents } from "../agents/agents.ts";
import { Settings } from "../settings/settings.ts";
import { Connections } from "../tools/connections.ts";
import { Versions } from "./versions.ts";

/** Changes to the workspace, each a version with its activity; with History off, the activity alone. */
export interface Interface {
  /**
   * Writes a new agent's file, named after the agent, recorded as `actor`'s activity. Answers the agent's id. A name no
   * id comes from, such as 李雷, gets the first free one of `agent`, `agent-2` and on.
   */
  readonly create: (
    draft: AgentDraft,
    actor: Actor,
  ) => Effect.Effect<AgentId, AgentIdTaken | SaveRefused>;
  /**
   * Writes `draft` into the agent's file, recorded as `actor`'s activity, unless the file no longer holds what `digest`
   * names. The agent keeps its id. False when the file says so already, so nothing is written.
   */
  readonly edit: (
    agentId: AgentId,
    draft: AgentDraft,
    digest: string,
    actor: Actor,
  ) => Effect.Effect<boolean, AgentNotFound | AgentChanged | SaveRefused>;
  /**
   * Changes one tool's rule in the agent's file, recorded as `actor`'s activity, unless the file no longer has the rule
   * you changed it from. False when it has the new one already, so nothing is written.
   */
  readonly setRule: (
    agentId: AgentId,
    change: RuleChange,
    actor: Actor,
  ) => Effect.Effect<boolean, AgentNotFound | AgentChanged | SaveRefused>;
  /**
   * Adds a connection to `goodbots.yaml`, recorded as `actor`'s activity. Only a public address with https: what reaches
   * your own network is yours to write in the file.
   */
  readonly addConnection: (
    connectionId: ConnectionId,
    reach: WebReach,
    actor: Actor,
  ) => Effect.Effect<void, AddressNotPublic | AddressUnknown | ConnectionIdTaken | SaveRefused>;
  /** Turns a connection of `goodbots.yaml` on or off, or removes it, recorded as `actor`'s activity. */
  readonly changeConnection: (
    connectionId: ConnectionId,
    change: ConnectionEdit,
    actor: Actor,
  ) => Effect.Effect<void, ConnectionNotFound | SaveRefused>;
  /** Writes the `model:` of `goodbots.yaml`, recorded as `actor`'s activity. */
  readonly chooseModel: (model: string, actor: Actor) => Effect.Effect<void, SaveRefused>;
  /** Writes the `timezone:` of `goodbots.yaml`, recorded as `actor`'s activity. Nothing when it is that one already. */
  readonly setTimezone: (
    timezone: DateTime.TimeZone.Named,
    actor: Actor,
  ) => Effect.Effect<void, SaveRefused>;
  /**
   * Writes the zone your browser is in as the `timezone:` of `goodbots.yaml`, recorded as `actor`'s activity. Nothing
   * when the file has one, even one goodbots can't read: that line is yours.
   */
  readonly learnTimezone: (
    timezone: DateTime.TimeZone.Named,
    actor: Actor,
  ) => Effect.Effect<void, SaveRefused>;
  /**
   * Writes an agent's file as one of its versions left it, recorded as `actor`'s activity with the version it made.
   * Answers whether it made one: a file that already reads that way gets no version and no activity.
   */
  readonly restore: (
    agentId: AgentId,
    versionId: CommitId,
    actor: Actor,
  ) => Effect.Effect<boolean, VersionNotFound | SaveRefused>;
  /**
   * Takes back what the version `versionId` changed in an agent's file, by restoring the one before it. Refused once the
   * file changed again, here or in another program, as that change would go too.
   */
  readonly undo: (
    agentId: AgentId,
    versionId: CommitId,
    actor: Actor,
  ) => Effect.Effect<void, AgentChanged | VersionNotFound | SaveRefused>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/History") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agents = yield* Agents.Service;
    const versions = yield* Versions.Service;
    const log = yield* ActivityLog.Service;
    const settings = yield* Settings.Service;
    const connections = yield* Connections.Service;
    const random = yield* SecureRandom;

    // The version can't share the activity's transaction, so it comes first and names the activity; the activity
    // then names the version. Uninterruptible, so a version made always gets its activity.
    const restore = Effect.fn("History.restore")(function* (
      agentId: AgentId,
      versionId: CommitId,
      actor: Actor,
    ) {
      const by = { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
      const made = yield* versions.restore(agentId, versionId, by);

      if (Option.isNone(made)) {
        return false;
      }

      yield* log.record(
        agentRestored(
          { agentId, restored: versionId, version: made.value },
          yield* DateTime.now,
          by,
        ),
      );

      return true;
    }, Effect.uninterruptible);

    const undo = Effect.fn("History.undo")(function* (
      agentId: AgentId,
      versionId: CommitId,
      actor: Actor,
    ) {
      // An edit made outside goodbots becomes a version, so it counts as one.
      yield* versions.current;

      const [last, before] = (yield* versions.of(agentId)).versions;

      if (last?.id !== versionId) {
        return yield* new AgentChanged({ agentId });
      }

      // The version that made the file has none before it.
      if (before === undefined) {
        return yield* new VersionNotFound({ versionId });
      }

      yield* restore(agentId, before.id, actor);
    });

    const create = Effect.fn("History.create")(function* (draft: AgentDraft, actor: Actor) {
      const by = { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };

      const saveAs = (agentId: AgentId) =>
        Effect.map(
          versions.save(
            WorkspaceSave.cases.AgentCreated.make({ agentId }),
            by,
            agents.create(agentId, draft),
          ),
          (version) => ({ agentId, version }),
        );

      const saveNumbered = (number: number): ReturnType<typeof saveAs> =>
        Effect.catchTag(
          saveAs(AgentId.make(number === 1 ? "agent" : `agent-${number}`)),
          "AgentIdTaken",
          () => saveNumbered(number + 1),
        );

      const { agentId, version } = yield* Option.match(agentIdOf(draft.name), {
        onNone: () => saveNumbered(1),
        onSome: saveAs,
      });

      yield* log.record(
        workspaceSaved(
          WorkspaceSave.cases.AgentCreated.make({ agentId }),
          version,
          yield* DateTime.now,
          by,
        ),
      );

      return agentId;
    }, Effect.uninterruptible);

    // A version made just before goodbots stopped, or while the database failed, has no entry: it gets it now.
    yield* Effect.forEach(yield* versions.recorded, log.record);

    /** Runs `write`, which makes `change`, as a version and its activity. */
    const save = Effect.fnUntraced(function* <E>(
      change: WorkspaceSave,
      actor: Actor,
      write: Effect.Effect<void, E>,
    ) {
      const by = { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
      const version = yield* versions.save(change, by, write);

      yield* log.record(workspaceSaved(change, version, yield* DateTime.now, by));
    });

    const edit = Effect.fn("History.edit")(function* (
      agentId: AgentId,
      draft: AgentDraft,
      digest: string,
      actor: Actor,
    ) {
      const { agent, instructions, digest: now } = yield* agents.open(agentId);

      if (now !== digest) {
        return yield* new AgentChanged({ agentId });
      }

      const { name, face } = agent;

      if (Equal.equals(draft, { name, ...(face && { face }), instructions })) {
        return false;
      }

      yield* save(
        WorkspaceSave.cases.AgentEdited.make({ agentId }),
        actor,
        agents.edit(agentId, draft, digest),
      );

      return true;
    }, Effect.uninterruptible);

    const setRule = Effect.fn("History.setRule")(function* (
      agentId: AgentId,
      change: RuleChange,
      actor: Actor,
    ) {
      const { agent, digest } = yield* agents.open(agentId);
      const now = Option.getOrUndefined(Record.get(agent.rules ?? {}, change.tool));

      if (now === change.to) {
        return false;
      }

      if (now !== change.from) {
        return yield* new AgentChanged({ agentId });
      }

      yield* save(
        WorkspaceSave.cases.AgentEdited.make({ agentId }),
        actor,
        agents.setRule(agentId, change, digest),
      );

      return true;
    }, Effect.uninterruptible);

    const addConnection = Effect.fn("History.addConnection")(function* (
      connectionId: ConnectionId,
      reach: WebReach,
      actor: Actor,
    ) {
      yield* connections.checkPublic(reach.url);

      yield* save(
        WorkspaceSave.cases.ConnectionChanged.make({ connectionId, change: "added" }),
        actor,
        settings.addConnection(connectionId, reach),
      );

      // A line deleted in the file leaves its sign-in behind.
      yield* connections.signOut(connectionId);
    }, Effect.uninterruptible);

    const changeConnection = Effect.fn("History.changeConnection")(function* (
      connectionId: ConnectionId,
      change: ConnectionEdit,
      actor: Actor,
    ) {
      yield* save(
        WorkspaceSave.cases.ConnectionChanged.make({ connectionId, change }),
        actor,
        settings.changeConnection(connectionId, change),
      );

      if (change === "removed") {
        yield* connections.signOut(connectionId);
      }
    }, Effect.uninterruptible);

    const chooseModel = Effect.fn("History.chooseModel")(
      (model: string, actor: Actor) =>
        save(WorkspaceSave.cases.ModelChosen.make({ model }), actor, settings.chooseModel(model)),
      Effect.uninterruptible,
    );

    // Every tab says its zone as it opens, so two can at once.
    const learning = yield* Semaphore.make(1);

    const setTimezone = Effect.fn("History.setTimezone")(function* (
      timezone: DateTime.TimeZone.Named,
      actor: Actor,
    ) {
      const { timezone: before } = yield* settings.current;

      if (Equal.equals(before, timezone)) {
        return;
      }

      yield* save(
        WorkspaceSave.cases.TimezoneSet.make({ timezone, from: "you" }),
        actor,
        settings.setTimezone(timezone),
      );
    }, Effect.uninterruptible);

    const learnTimezone = Effect.fn("History.learnTimezone")(
      function* (timezone: DateTime.TimeZone.Named, actor: Actor) {
        const { timezone: set, warnings } = yield* settings.current;

        if (set !== undefined || Array.some(warnings, ({ field }) => field === "timezone")) {
          return;
        }

        yield* save(
          WorkspaceSave.cases.TimezoneSet.make({ timezone, from: "browser" }),
          actor,
          settings.setTimezone(timezone),
        );
      },
      Effect.uninterruptible,
      Semaphore.withPermit(learning),
    );

    return Service.of({
      create,
      edit,
      setRule,
      addConnection,
      changeConnection,
      chooseModel,
      setTimezone,
      learnTimezone,
      restore,
      undo,
    });
  }),
);

export * as History from "./history.ts";
