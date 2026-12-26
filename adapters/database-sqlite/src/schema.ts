import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const project = sqliteTable("project", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
});

export const thread = sqliteTable(
  "thread",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id").notNull(),
    projectId: text("project_id").references(() => project.id),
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
 * `requester`, `call` and `ruled_by` hold JSON. `call_id` copies the call's id out of it, so one requester's call is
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
    readOutside: integer("read_outside", { mode: "boolean" }),
    status: text("status").notNull(),
    createdAt: text("created_at").notNull(),
    decidedAt: text("decided_at"),
  },
  (table) => [
    uniqueIndex("approval_call").on(table.requester, table.callId),
    index("approval_status").on(table.status, table.createdAt),
  ],
);

/** What a memory says now. Without a project it is global. */
export const memory = sqliteTable(
  "memory",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").references(() => project.id),
    text: text("text").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    forgottenAt: text("forgotten_at"),
  },
  (table) => [index("memory_project").on(table.projectId, table.id)],
);

/**
 * Every state a memory was in. `id` is the id of the activity that records the change; `author` and `source` hold
 * JSON. Deleting a memory deletes its rows here with it.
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
