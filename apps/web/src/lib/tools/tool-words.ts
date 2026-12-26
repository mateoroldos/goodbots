import { ThreadTools } from "@goodbots/core/thread-tools";
import { partsOf } from "@goodbots/domain/connection";
import { Option } from "effect";
import { inWords } from "#lib/tools/params.ts";

/** Connections whose name would read as goodbots' own tools, or yours. */
const misleading: ReadonlySet<string | undefined> = new Set(["goodbots", "you", "your-tool"]);

/**
 * The name of a tool goodbots didn't write, in words, and the connection it is of: `linear__create_issue` is "Create
 * issue", of "Linear". One without a connection is your own. Nothing for a name that isn't spelt so simply, that
 * could mislead, or that is one of goodbots' own.
 */
export const toolWords = (name: string) => {
  if (ThreadTools.allNames.has(name)) {
    return undefined;
  }

  const { connection, tool } = Option.getOrElse(partsOf(name), () => ({
    connection: undefined,
    tool: name,
  }));

  if (misleading.has(connection)) {
    return undefined;
  }

  const words = inWords(tool.replaceAll("-", "_"));
  const of = connection === undefined ? undefined : inWords(connection.replaceAll("-", "_"));

  return words === undefined || (connection !== undefined && of === undefined)
    ? undefined
    : { words, of };
};
