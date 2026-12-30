import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** `status_origins` and `status_written` hold JSON. */
export const project = sqliteTable("project", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  status: text("status").notNull(),
  statusOrigins: text("status_origins"),
  statusCheckedAt: text("status_checked_at"),
  statusWritten: text("status_written"),
  taskLayout: text("task_layout"),
  createdAt: text("created_at").notNull(),
});

/** The pages on a project's Board. `origins` holds JSON. */
export const link = sqliteTable(
  "link",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id),
    title: text("title").notNull(),
    url: text("url").notNull(),
    origins: text("origins"),
    changedIn: text("changed_in"),
    createdAt: text("created_at").notNull(),
    removedAt: text("removed_at"),
  },
  (table) => [index("link_project").on(table.projectId, table.id)],
);

/** What there is to do in a project. `origins` and `undo` hold JSON. */
export const task = sqliteTable(
  "task",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id),
    title: text("title").notNull(),
    origins: text("origins"),
    stage: text("stage").notNull(),
    movedAt: text("moved_at").notNull(),
    undo: text("undo"),
    createdAt: text("created_at").notNull(),
    removedAt: text("removed_at"),
  },
  (table) => [index("task_project").on(table.projectId, table.id)],
);

export const thread = sqliteTable(
  "thread",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id").notNull(),
    projectId: text("project_id").references(() => project.id),
    scheduleId: text("schedule_id").references(() => schedule.id),
    title: text("title").notNull(),
    named: text("named").notNull(),
    createdAt: text("created_at").notNull(),
    startedOn: text("started_on"),
  },
  (table) => [index("thread_project").on(table.projectId)],
);

export const message = sqliteTable(
  "message",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => thread.id),
    turnId: text("turn_id")
      .notNull()
      .references(() => turn.id),
    author: text("author").notNull(),
    parts: text("parts").notNull(),
    usage: text("usage"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("message_thread").on(table.threadId, table.id)],
);

/** Without a thread it was never sent. `content` holds JSON. The bytes are in the folder of files, under its id. */
export const file = sqliteTable(
  "file",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").references(() => thread.id),
    /** Set once its day passed unsent, so no message takes it while its bytes go. */
    expired: integer("expired", { mode: "boolean" }),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    content: text("content").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("file_thread").on(table.threadId, table.id)],
);

/** `trigger` holds JSON; `status` changes only through a guarded update. */
export const turn = sqliteTable(
  "turn",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id")
      .notNull()
      .references(() => thread.id),
    trigger: text("trigger").notNull(),
    status: text("status").notNull(),
    failure: text("failure"),
    failureDetail: text("failure_detail"),
    startedOn: text("started_on"),
    resumedOn: text("resumed_on"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("turn_thread").on(table.threadId, table.id),
    index("turn_status").on(table.status),
  ],
);

/**
 * `actor` and `action` hold JSON, so new kinds of activity need no migration.
 * `kind` (the action's tag) and `project_id` copy what queries filter on out of the JSON.
 */
export const activity = sqliteTable(
  "activity",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    projectId: text("project_id").references(() => project.id),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("activity_project").on(table.projectId, table.id)],
);

/**
 * `requester`, `call`, `ruled_by`, `read` and `given` hold JSON. `call_id` copies the call's id out of it, so one requester's call is
 * stored once; SQLite counts nulls as distinct, so calls without an id never collide.
 */
export const approval = sqliteTable(
  "approval",
  {
    id: text("id").primaryKey(),
    requester: text("requester").notNull(),
    call: text("call").notNull(),
    callId: text("call_id"),
    projectId: text("project_id").references(() => project.id),
    reason: text("reason"),
    ruledBy: text("ruled_by"),
    read: text("read"),
    given: text("given"),
    status: text("status").notNull(),
    createdAt: text("created_at").notNull(),
    decidedAt: text("decided_at"),
  },
  (table) => [
    uniqueIndex("approval_call").on(table.requester, table.callId),
    index("approval_status").on(table.status, table.createdAt),
  ],
);

/** What a memory says now. Without a project it is global. `origins` holds JSON. */
export const memory = sqliteTable(
  "memory",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").references(() => project.id),
    text: text("text").notNull(),
    origins: text("origins"),
    checkedAt: text("checked_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    forgottenAt: text("forgotten_at"),
  },
  (table) => [index("memory_project").on(table.projectId, table.id)],
);

/**
 * Every state a memory was in. `id` is the id of the activity that records the change; `origins`, `author`
 * and `source` hold JSON. Deleting a memory deletes its rows here with it.
 */
export const memoryVersion = sqliteTable(
  "memory_version",
  {
    id: text("id").primaryKey(),
    memoryId: text("memory_id")
      .notNull()
      .references(() => memory.id),
    projectId: text("project_id").references(() => project.id),
    text: text("text").notNull(),
    origins: text("origins"),
    author: text("author").notNull(),
    source: text("source"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("memory_version_memory").on(table.memoryId, table.id)],
);

/** The passkeys that sign you in, each with the public key that checks it. */
export const passkey = sqliteTable("passkey", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  host: text("host").notNull(),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  uses: integer("uses").notNull(),
  createdAt: text("created_at").notNull(),
});

/** The browsers you signed in. Only the hash of a device's token is here, so reading this table signs no one in. One that a passkey signed in goes with it. */
export const device = sqliteTable("device", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  passkeyId: text("passkey_id").references(() => passkey.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
  usedAt: text("used_at").notNull(),
});

/** The chat you linked in each channel. */
export const channelLink = sqliteTable("channel_link", {
  channelId: text("channel_id").primaryKey(),
  userId: text("user_id").notNull(),
  chatId: text("chat_id").notNull(),
  bot: text("bot").notNull(),
  name: text("name").notNull(),
  agentId: text("agent_id"),
  threadId: text("thread_id").references(() => thread.id),
  createdAt: text("created_at").notNull(),
});

/** What came from a linked chat. `message_id` points to no row until the message is in its thread. */
export const channelMessage = sqliteTable(
  "channel_message",
  {
    channelId: text("channel_id")
      .notNull()
      .references(() => channelLink.channelId, { onDelete: "cascade" }),
    key: text("key").notNull(),
    postId: text("post_id").notNull(),
    messageId: text("message_id").notNull(),
    agentId: text("agent_id").notNull(),
    threadId: text("thread_id").references(() => thread.id),
  },
  (table) => [
    primaryKey({ columns: [table.channelId, table.key] }),
    uniqueIndex("channel_message_message").on(table.messageId),
  ],
);

/**
 * What a linked chat was told of. `topic` is the id of a turn or an approval. `status` is `telling` while goodbots
 * doesn't know that it arrived, `shown` while an approval is owed its decision, in `post_id`, and `settled` after.
 */
export const channelTold = sqliteTable(
  "channel_told",
  {
    channelId: text("channel_id")
      .notNull()
      .references(() => channelLink.channelId, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    status: text("status", { enum: ["telling", "shown", "settled"] }).notNull(),
    postId: text("post_id"),
  },
  (table) => [primaryKey({ columns: [table.channelId, table.topic] })],
);

/** `when`, `origins` and `undo` hold JSON. Without `due_at` it is paused, or ended at `ended_at`. */
export const schedule = sqliteTable(
  "schedule",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id").notNull(),
    projectId: text("project_id").references(() => project.id),
    title: text("title").notNull(),
    ask: text("ask").notNull(),
    origins: text("origins"),
    when: text("when").notNull(),
    zone: text("zone").notNull(),
    undo: text("undo"),
    dueAt: text("due_at"),
    endedAt: text("ended_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("schedule_due").on(table.dueAt)],
);

/** One row for each date a schedule had. `became` holds JSON; `kind`, its tag, copies what queries filter on out of it. */
export const scheduleRun = sqliteTable(
  "schedule_run",
  {
    id: text("id").primaryKey(),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schedule.id),
    dueAt: text("due_at").notNull(),
    by: text("by").notNull(),
    kind: text("kind").notNull(),
    became: text("became").notNull(),
  },
  (table) => [
    uniqueIndex("schedule_run_date").on(table.scheduleId, table.dueAt),
    index("schedule_run_kind").on(table.kind),
  ],
);
