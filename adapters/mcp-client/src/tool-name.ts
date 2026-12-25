import { createHash } from "node:crypto";
import { ToolSource } from "@goodbots/core/tool-source";
import type { ConnectionId } from "@goodbots/domain/connection";
import { toolPrefix } from "@goodbots/domain/connection";

/**
 * What goodbots calls `name`, a tool of the connection `id`: `linear__create_issue`. A name no provider would take is
 * cleaned and cut, and ends with a mark made from the whole name: the same each time, and its own.
 */
export const toolName = (id: ConnectionId, name: string) => {
  const full = `${toolPrefix(id)}${name}`;

  if (ToolSource.isUsable(full)) {
    return full;
  }

  const mark = createHash("sha256").update(name).digest("hex").slice(0, 6);

  return `${full.replaceAll(/[^\w-]/g, "_").slice(0, ToolSource.longestName - mark.length - 1)}_${mark}`;
};
