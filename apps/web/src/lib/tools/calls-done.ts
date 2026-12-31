import { BoardTools } from "@goodbots/core/board-tools";
import { InstructionTools } from "@goodbots/core/instruction-tools";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { ScheduleTools } from "@goodbots/core/schedule-tools";
import { WebTools } from "@goodbots/core/web-tools";
import { Array, Record } from "effect";
import { toolWords } from "#lib/tools/tool-words.ts";

/** What `count` finished calls of each of goodbots' own tools did. */
const own = new Map<string, (count: number) => string>([
  [
    ProjectTools.SetProjectStatus.name,
    (count) =>
      count === 1 ? "set the project's status" : `set the project's status ${count} times`,
  ],
  [BoardTools.ReadBoard.name, () => "looked at the Board"],
  [BoardTools.AddTasks.name, () => "added tasks"],
  [
    BoardTools.ChangeTask.name,
    (count) => (count === 1 ? "changed a task" : `changed tasks ${count} times`),
  ],
  [
    BoardTools.RemoveTask.name,
    (count) => (count === 1 ? "removed a task" : `removed ${count} tasks`),
  ],
  [BoardTools.AddLink.name, (count) => (count === 1 ? "added a link" : `added ${count} links`)],
  [
    BoardTools.RemoveLink.name,
    (count) => (count === 1 ? "removed a link" : `removed ${count} links`),
  ],
  [WebTools.WebFetch.name, (count) => (count === 1 ? "read a page" : `read ${count} pages`)],
  ["WebSearch", (count) => (count === 1 ? "searched the web" : `searched the web ${count} times`)],
  [
    ResultTools.ReadResult.name,
    (count) => (count === 1 ? "read more of a long result" : "read more of long results"),
  ],
  [
    ResultTools.ReadFile.name,
    (count) => (count === 1 ? "read more of a file" : "read more of files"),
  ],
  [
    MemoryTools.Remember.name,
    (count) => (count === 1 ? "remembered one thing" : `remembered ${count} things`),
  ],
  [
    MemoryTools.Forget.name,
    (count) => (count === 1 ? "forgot a memory" : `forgot ${count} memories`),
  ],
  [InstructionTools.ChangeInstructions.name, () => "changed its instructions"],
  [
    ScheduleTools.AddSchedule.name,
    (count) => (count === 1 ? "added a schedule" : `added ${count} schedules`),
  ],
  [
    ScheduleTools.ChangeSchedule.name,
    (count) => (count === 1 ? "changed a schedule" : `changed schedules ${count} times`),
  ],
  [
    ScheduleTools.EndSchedule.name,
    (count) => (count === 1 ? "ended a schedule" : `ended ${count} schedules`),
  ],
  [ScheduleTools.ListSchedules.name, () => "looked at its schedules"],
]);

/** What calls of the tools `names` did, which goodbots didn't write: named when they are all of one. */
const usedOthers = (names: Array.NonEmptyReadonlyArray<string>) => {
  const [name, ...others] = names;
  const named = others.every((other) => other === name) ? toolWords(name) : undefined;
  const words = named?.of === undefined ? named?.words : `${named.words} · ${named.of}`;

  if (others.length === 0) {
    return `used ${words ?? "a tool"}`;
  }

  return `used ${words ?? "tools"} ${names.length} times`;
};

/** Finished calls in one line, by the names of their tools: "Searched the web, read 4 pages". */
export const callsDone = (names: ReadonlyArray<string>) => {
  const byTool = Array.groupBy(names, (name) => (own.has(name) ? name : ""));

  const line = Array.join(
    Record.collect(byTool, (name, calls) => own.get(name)?.(calls.length) ?? usedOthers(calls)),
    ", ",
  );

  return line.charAt(0).toUpperCase() + line.slice(1);
};
