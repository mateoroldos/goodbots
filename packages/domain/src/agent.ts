import { Schema } from "effect";
import { prefixedUuidV7 } from "./id.ts";
import { Text } from "./text.ts";

export const AgentId = Schema.String.pipe(
  Schema.check(Schema.isPattern(prefixedUuidV7("agt"))),
  Schema.brand("AgentId"),
);

export type AgentId = typeof AgentId.Type;

/** Its instructions live in the workspace repository, not here. */
export const Agent = Schema.Struct({
  id: AgentId,
  name: Text,
});

export type Agent = typeof Agent.Type;
