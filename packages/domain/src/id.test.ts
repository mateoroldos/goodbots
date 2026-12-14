import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import { ActivityId } from "./activity.ts";
import { AgentId } from "./agent.ts";
import { MessageId } from "./message.ts";
import { ProjectId } from "./project.ts";
import { ThreadId } from "./thread.ts";

const uuidV7 = "0193b2c4-5d6e-7f80-9a1b-2c3d4e5f6a7b";

it.each([
  { name: "ProjectId", schema: ProjectId, prefix: "prj", other: "thr" },
  { name: "AgentId", schema: AgentId, prefix: "agt", other: "prj" },
  { name: "ThreadId", schema: ThreadId, prefix: "thr", other: "agt" },
  { name: "MessageId", schema: MessageId, prefix: "msg", other: "thr" },
  { name: "ActivityId", schema: ActivityId, prefix: "act", other: "msg" },
])("$name accepts $prefix_ with a UUIDv7 and rejects other ids", ({ schema, prefix, other }) => {
  assert.isTrue(Schema.is(schema)(`${prefix}_${uuidV7}`));

  for (const id of [
    "",
    uuidV7,
    `${other}_${uuidV7}`,
    `${prefix}_0193b2c4-5d6e-4f80-9a1b-2c3d4e5f6a7b`,
    `${prefix}_0193B2C4-5D6E-7F80-9A1B-2C3D4E5F6A7B`,
  ]) {
    assert.isFalse(Schema.is(schema)(id));
  }
});
