import type { DateTime } from "effect";
import { Option, Schema, Struct } from "effect";
import { AgentId } from "./agent.ts";
import type { Approval } from "./approval.ts";
import { ApprovalId, Decision, Requester, ToolCall } from "./approval.ts";
import type { LinkedChat } from "./channel.ts";
import { ChannelId } from "./channel.ts";
import { ConnectionChange, ConnectionId } from "./connection.ts";
import type { Device } from "./device.ts";
import { DeviceId, DeviceName } from "./device.ts";
import type { StoredFile } from "./file.ts";
import { FileName } from "./file-id.ts";
import { PrefixedId } from "./id.ts";
import type { Link } from "./link.ts";
import { LinkChange, LinkId } from "./link.ts";
import type { Memory } from "./memory.ts";
import { MemoryId } from "./memory.ts";
import type { Passkey } from "./passkey.ts";
import { PasskeyId } from "./passkey.ts";
import type { Project } from "./project.ts";
import { ProjectId } from "./project-id.ts";
import { KeyedProvider } from "./provider.ts";
import { RuledBy } from "./rule.ts";
import type { Schedule } from "./schedule.ts";
import { ScheduleChange, ScheduleId } from "./schedule.ts";
import { ModelName } from "./settings.ts";
import type { Task } from "./task.ts";
import { Stage, TaskChange, TaskId } from "./task.ts";
import { Text } from "./text.ts";
import type { Thread } from "./thread.ts";
import { CommitId, ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export const ActivityId = PrefixedId("act", "ActivityId");

export type ActivityId = typeof ActivityId.Type;

/** Who did it. */
export const Actor = Schema.TaggedUnion({
  /** You, from the web app or a chat. */
  You: {},
  /** One of your agents, through a tool: Randal sets a project's status. */
  Agent: { agentId: AgentId },
  /** An agent goodbots doesn't run, through goodbots' API: Claude Code asks for an approval. */
  Outside: { client: Text },
  /** A schedule, at one of its dates. */
  Schedule: {},
});

export type Actor = typeof Actor.Type;

/** Your time zone, and what gave it: your browser, when you had set none, or you. */
const TimezoneSet = {
  timezone: Schema.TimeZoneNamedFromString,
  from: Schema.Literals(["browser", "you"]),
};

/** What changed in the install, beyond the conversation itself. */
export const Action = Schema.TaggedUnion({
  ProjectCreated: { projectId: ProjectId },
  ProjectStatusSet: { projectId: ProjectId, status: Text },
  /** A project's status set again to the words it has: it still stands. */
  ProjectStatusSetAgain: { projectId: ProjectId, status: Text },
  /** You said a project's status, which outside text may be behind, is correct, or took that back. */
  ProjectStatusChecked: { projectId: ProjectId, status: Text },
  ProjectStatusUnchecked: { projectId: ProjectId, status: Text },
  ApprovalRequested: { approvalId: ApprovalId },
  ApprovalDecided: { approvalId: ApprovalId, decision: Decision },
  ThreadStarted: { threadId: ThreadId },
  /**
   * A call that changes something outside goodbots and went ahead without asking you, as `by` lets it. Written before it
   * runs: whether it did what it says is in the thread. A call you approved has an `ApprovalDecided` instead.
   */
  ChangeStartedUnasked: { threadId: ThreadId, turnId: TurnId, call: ToolCall, by: RuledBy },
  /** A thread given the title `title`. */
  ThreadNamed: { threadId: ThreadId, title: Text },
  /** An agent's file written as the version `restored` left it, which made the version `version`. */
  AgentRestored: { agentId: AgentId, restored: CommitId, version: CommitId },
  /** A new agent's file, which made the version `version`: none with History off. */
  AgentCreated: { agentId: AgentId, version: Schema.optionalKey(CommitId) },
  /** A change to an agent's file made in goodbots, which made the version `version`: none with History off. */
  AgentEdited: { agentId: AgentId, version: Schema.optionalKey(CommitId) },
  /** A line under `connections:` in `goodbots.yaml` written in goodbots, which made the version `version`: none with History off. */
  ConnectionChanged: {
    connectionId: ConnectionId,
    change: ConnectionChange,
    version: Schema.optionalKey(CommitId),
  },
  /** The `model:` of `goodbots.yaml` written in goodbots, which made the version `version`: none with History off. */
  ModelChosen: { model: ModelName, version: Schema.optionalKey(CommitId) },
  /** The `timezone:` of `goodbots.yaml` written in goodbots, which made the version `version`: none with History off. */
  TimezoneSet: { ...TimezoneSet, version: Schema.optionalKey(CommitId) },
  /** You saved the key of a model provider in goodbots, or deleted it. */
  ModelKeySaved: { provider: KeyedProvider },
  ModelKeyRemoved: { provider: KeyedProvider },
  /** You signed goodbots in to a service with your browser, or out of it. */
  ConnectionSignedIn: { connectionId: ConnectionId },
  ConnectionSignedOut: { connectionId: ConnectionId },
  /** You signed a browser in to goodbots, or out of it. Named here too, as signing out deletes the device. */
  DeviceSignedIn: { deviceId: DeviceId, name: DeviceName },
  DeviceSignedOut: { deviceId: DeviceId, name: DeviceName },
  /** You added a passkey that signs you in, or removed it. */
  PasskeyAdded: { passkeyId: PasskeyId, name: DeviceName },
  PasskeyRemoved: { passkeyId: PasskeyId, name: DeviceName },
  /** A chat in a channel linked to you, whom its service calls `name`: you talk to your agents and approve there. */
  ChannelLinked: { channelId: ChannelId, name: Text },
  ChannelUnlinked: { channelId: ChannelId },
  /** Names the memory and never what it says, as the six below: deleting one leaves its words nowhere. */
  MemoryRemembered: { memoryId: MemoryId },
  /** A memory given a new text. */
  MemoryEdited: { memoryId: MemoryId },
  /** A memory hidden from threads, kept with every state it was in. */
  MemoryForgotten: { memoryId: MemoryId },
  /** A forgotten memory brought back, so threads read it again. */
  MemoryUnforgotten: { memoryId: MemoryId },
  /** You said a memory, which outside text may be behind, is correct, or took that back. */
  MemoryChecked: { memoryId: MemoryId },
  MemoryUnchecked: { memoryId: MemoryId },
  /** A memory deleted with every state it was in. */
  MemoryDeleted: { memoryId: MemoryId },
  /** You deleted a file for good. Its thread keeps its name, and so does this. */
  FileDeleted: { name: FileName, threadId: Schema.optionalKey(ThreadId) },
  /** A schedule, under the title it has after the change. Its runs are threads, which say so themselves. */
  ScheduleChanged: { scheduleId: ScheduleId, change: ScheduleChange, title: Text },
  /** A link on a project's Board. */
  LinkChanged: { linkId: LinkId, change: LinkChange, title: Text },
  /** A task on a project's Board, under the title and at the stage it has after the change. */
  TaskChanged: { taskId: TaskId, change: TaskChange, title: Text, stage: Stage },
});

export type Action = typeof Action.Type;

/** One entry in the install's activity log, written in the same transaction as the change it records. */
export const Activity = Schema.Struct({
  id: ActivityId,
  actor: Actor,
  action: Action,
  /** The project it happened in, so a project's activity reads without opening every action. */
  projectId: Schema.optionalKey(ProjectId),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Activity = typeof Activity.Type;

/** Who made a change: what a store needs to write the change's activity. */
export interface Attribution {
  readonly activityId: ActivityId;
  readonly actor: Actor;
}

/** The entry for a new project. */
export const projectCreated = (project: Project, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ProjectCreated.make({ projectId: project.id }),
    projectId: project.id,
    createdAt: project.createdAt,
  });

/** The entry for a change to a project's status, written at `at`. */
const projectStatusChanged =
  (
    kind:
      | "ProjectStatusSet"
      | "ProjectStatusSetAgain"
      | "ProjectStatusChecked"
      | "ProjectStatusUnchecked",
  ) =>
  (project: Project, at: DateTime.Utc, by: Attribution) =>
    Activity.make({
      id: by.activityId,
      actor: by.actor,
      action: Action.cases[kind].make({ projectId: project.id, status: project.status }),
      projectId: project.id,
      createdAt: at,
    });

/** The entry for a project's new status. */
export const projectStatusSet = projectStatusChanged("ProjectStatusSet");

/** The entry for a status set again to the same words. */
export const projectStatusSetAgain = projectStatusChanged("ProjectStatusSetAgain");

/** The entry for a status you said is correct. */
export const projectStatusChecked = projectStatusChanged("ProjectStatusChecked");

/** The entry for a status you no longer say is correct. */
export const projectStatusUnchecked = projectStatusChanged("ProjectStatusUnchecked");

/** Who asked for an approval, as the activity names them. */
const actorOf = (requester: Requester) =>
  Requester.match(requester, {
    Agent: ({ agentId }) => Actor.cases.Agent.make({ agentId }),
    Outside: ({ client }) => Actor.cases.Outside.make({ client }),
  });

/** The entry for a new approval, by whoever asked for it. */
export const approvalRequested = (approval: Approval, activityId: ActivityId) =>
  Activity.make({
    id: activityId,
    actor: actorOf(approval.requester),
    action: Action.cases.ApprovalRequested.make({ approvalId: approval.id }),
    ...Struct.pick(approval, ["projectId"]),
    createdAt: approval.createdAt,
  });

/** The entry for a decided approval, at `at`. */
export const approvalDecided = (
  approval: Approval,
  decision: Decision,
  at: DateTime.Utc,
  by: Attribution,
) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ApprovalDecided.make({ approvalId: approval.id, decision }),
    ...Struct.pick(approval, ["projectId"]),
    createdAt: at,
  });

/** The entry for a call in `thread` that is about to go ahead without asking you, at `at`. */
export const changeStartedUnasked = (
  thread: Thread,
  ran: Pick<typeof Action.cases.ChangeStartedUnasked.Type, "turnId" | "call" | "by">,
  at: DateTime.Utc,
  activityId: ActivityId,
) =>
  Activity.make({
    id: activityId,
    actor: Actor.cases.Agent.make({ agentId: thread.agentId }),
    action: Action.cases.ChangeStartedUnasked.make({ threadId: thread.id, ...ran }),
    ...Struct.pick(thread, ["projectId"]),
    createdAt: at,
  });

/** The entry for a new thread, in the thread's project when it has one. */
export const threadStarted = (thread: Thread, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ThreadStarted.make({ threadId: thread.id }),
    ...Struct.pick(thread, ["projectId"]),
    createdAt: thread.createdAt,
  });

/** The entry for a thread named `title` at `at`, in the thread's project when it has one. */
export const threadNamed = (thread: Thread, title: string, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ThreadNamed.make({ threadId: thread.id, title }),
    ...Struct.pick(thread, ["projectId"]),
    createdAt: at,
  });

/** The entry for an agent's file restored to the version `restored`, which made `version`, written at `at`. */
export const agentRestored = (
  restore: { readonly agentId: AgentId; readonly restored: CommitId; readonly version: CommitId },
  at: DateTime.Utc,
  by: Attribution,
) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.AgentRestored.make(restore),
    createdAt: at,
  });

/** A change goodbots writes to the workspace, as its version and its activity both tell it. */
export const WorkspaceSave = Schema.TaggedUnion({
  AgentCreated: { agentId: AgentId },
  AgentEdited: { agentId: AgentId },
  ConnectionChanged: { connectionId: ConnectionId, change: ConnectionChange },
  ModelChosen: { model: ModelName },
  TimezoneSet,
});

export type WorkspaceSave = typeof WorkspaceSave.Type;

/** The entry for `save`, which made `version` if History is on, written at `at`. */
export const workspaceSaved = (
  save: WorkspaceSave,
  version: Option.Option<CommitId>,
  at: DateTime.Utc,
  by: Attribution,
) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: {
      ...save,
      ...Option.match(version, { onNone: () => ({}), onSome: (version) => ({ version }) }),
    },
    createdAt: at,
  });

/** The entry for a device that signed in. */
export const deviceSignedIn = ({ id, name, createdAt }: Device, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.DeviceSignedIn.make({ deviceId: id, name }),
    createdAt,
  });

/** The entry for a device signed out at `at`. */
export const deviceSignedOut = ({ id, name }: Device, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.DeviceSignedOut.make({ deviceId: id, name }),
    createdAt: at,
  });

/** The entry for a passkey added. */
export const passkeyAdded = ({ id, name, createdAt }: Passkey, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.PasskeyAdded.make({ passkeyId: id, name }),
    createdAt,
  });

/** The entry for a passkey removed at `at`. */
export const passkeyRemoved = ({ id, name }: Passkey, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.PasskeyRemoved.make({ passkeyId: id, name }),
    createdAt: at,
  });

/** The entry for a chat you linked. */
export const channelLinked = ({ channelId, name, createdAt }: LinkedChat, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ChannelLinked.make({ channelId, name }),
    createdAt,
  });

/** The entry for a channel that no longer hears you, at `at`. */
export const channelUnlinked = (channelId: ChannelId, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ChannelUnlinked.make({ channelId }),
    createdAt: at,
  });

/** The entry for a change to a memory, in the memory's project when it has one, written at `at`. */
const memoryChanged =
  (
    kind:
      | "MemoryRemembered"
      | "MemoryEdited"
      | "MemoryForgotten"
      | "MemoryUnforgotten"
      | "MemoryChecked"
      | "MemoryUnchecked"
      | "MemoryDeleted",
  ) =>
  (memory: Memory, at: DateTime.Utc, by: Attribution) =>
    Activity.make({
      id: by.activityId,
      actor: by.actor,
      action: Action.cases[kind].make({ memoryId: memory.id }),
      ...Struct.pick(memory, ["projectId"]),
      createdAt: at,
    });

/** The entry for a new memory. */
export const memoryRemembered = memoryChanged("MemoryRemembered");

/** The entry for a memory given a new text. */
export const memoryEdited = memoryChanged("MemoryEdited");

/** The entry for a memory that threads stop reading. */
export const memoryForgotten = memoryChanged("MemoryForgotten");

/** The entry for a forgotten memory brought back. */
export const memoryUnforgotten = memoryChanged("MemoryUnforgotten");

/** The entry for a memory you said is correct. */
export const memoryChecked = memoryChanged("MemoryChecked");

/** The entry for a memory you no longer say is correct. */
export const memoryUnchecked = memoryChanged("MemoryUnchecked");

/** The entry for a memory deleted with all its versions. */
export const memoryDeleted = memoryChanged("MemoryDeleted");

/** The entry for a file deleted at `at`, in the project of its thread when it has one. */
export const fileDeleted = (
  file: StoredFile,
  projectId: ProjectId | undefined,
  at: DateTime.Utc,
  by: Attribution,
) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.FileDeleted.make(Struct.pick(file, ["name", "threadId"])),
    ...(projectId !== undefined && { projectId }),
    createdAt: at,
  });

/** The entry for a schedule after `change`, in its project when it has one, written at `at`. */
export const scheduleChanged = (
  schedule: Schedule,
  change: ScheduleChange,
  at: DateTime.Utc,
  by: Attribution,
) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.ScheduleChanged.make({
      scheduleId: schedule.id,
      change,
      title: schedule.title,
    }),
    ...Struct.pick(schedule, ["projectId"]),
    createdAt: at,
  });

/** The entry for a link after `change`, written at `at`. */
export const linkChanged = (link: Link, change: LinkChange, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.LinkChanged.make({ linkId: link.id, change, title: link.title }),
    projectId: link.projectId,
    createdAt: at,
  });

/** The entry for a task after `change`, written at `at`. */
export const taskChanged = (task: Task, change: TaskChange, at: DateTime.Utc, by: Attribution) =>
  Activity.make({
    id: by.activityId,
    actor: by.actor,
    action: Action.cases.TaskChanged.make({
      taskId: task.id,
      change,
      ...Struct.pick(task, ["title", "stage"]),
    }),
    projectId: task.projectId,
    createdAt: at,
  });
