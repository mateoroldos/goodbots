import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { WebTools } from "@goodbots/core/web-tools";
import { Array, Record } from "effect";

/** What `count` finished calls of each of goodbots' own tools did. */
const own = new Map<string, (count: number) => string>([
  [
    ProjectTools.SetProjectStatus.name,
    (count) =>
      count === 1 ? "set the project's status" : `set the project's status ${count} times`,
  ],
  [WebTools.WebFetch.name, (count) => (count === 1 ? "read a page" : `read ${count} pages`)],
  ["WebSearch", (count) => (count === 1 ? "searched the web" : `searched the web ${count} times`)],
  [
    ResultTools.ReadResult.name,
    (count) => (count === 1 ? "read more of a long result" : "read more of long results"),
  ],
  [
    MemoryTools.Remember.name,
    (count) => (count === 1 ? "remembered one thing" : `remembered ${count} things`),
  ],
  [
    MemoryTools.Forget.name,
    (count) => (count === 1 ? "forgot a memory" : `forgot ${count} memories`),
  ],
]);

const usedOthers = (count: number) => (count === 1 ? "used a tool" : `used tools ${count} times`);

/** Finished calls in one line, by the names of their tools: "Searched the web, read 4 pages". */
export const callsDone = (names: ReadonlyArray<string>) => {
  const byTool = Array.groupBy(names, (name) => (own.has(name) ? name : ""));

  const line = Array.join(
    Record.collect(byTool, (name, calls) => (own.get(name) ?? usedOthers)(calls.length)),
    ", ",
  );

  return line.charAt(0).toUpperCase() + line.slice(1);
};
