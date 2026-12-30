import type { Origins } from "@goodbots/domain/origin";
import type { AllGiven } from "@goodbots/domain/given";
import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { ScheduleTools } from "@goodbots/core/schedule-tools";
import { WebTools } from "@goodbots/core/web-tools";
import type { Approval, ToolCall } from "@goodbots/domain/approval";
import { partsOf } from "@goodbots/domain/connection";
import type { Memory } from "@goodbots/domain/memory";
import type { Project } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import type { Schedule } from "@goodbots/domain/schedule";
import { DateTime, Match, Option, Schema } from "effect";
import type { Verbs } from "#lib/connections/known-services.ts";
import { verbsAt } from "#lib/connections/known-services.ts";
import { rhythmWords } from "#lib/schedules/schedule-words.ts";
import { exact, readable } from "#lib/text/agent-text.ts";
import { paramsInLine } from "#lib/tools/about.ts";
import type { Field } from "#lib/tools/params.ts";
import { jsonOf, restOf } from "#lib/tools/params.ts";
import { toolWords } from "#lib/tools/tool-words.ts";

/** Whether `when` is a time on a clock, not a wait. */
const isByClock = (when: ScheduleTools.When) => !("inMinutes" in when || "everyMinutes" in when);

/** The clocks of `zone`, as a time names them: "Europe/Madrid time". */
const clocksOf = (zone: DateTime.TimeZone) => `${DateTime.zoneToString(zone)} time`;

/** When a schedule runs, in words: every time of it, by `clocks`, if it goes by any. */
const whenWords = (when: ScheduleTools.When, clocks: string) => {
  if ("inMinutes" in when) {
    return `Once, ${when.inMinutes === 1 ? "a minute" : `${when.inMinutes} minutes`} from now`;
  }

  const rhythm = rhythmWords(when, Infinity);

  return isByClock(when) ? `${rhythm}, ${clocks}` : rhythm;
};

const zoneWords = (zone: DateTime.TimeZone) => `Runs on ${clocksOf(zone)}`;

const ownClocks = "in the schedule's own time zone";

/** The params that the words for when say. */
const whenParams = (when: ScheduleTools.When | undefined) =>
  when === undefined || isByClock(when) ? ["when", "zone"] : ["when"];

/**
 * When a schedule runs from now on. A call that gives only a zone says no time, and one that gives only times names no
 * zone: another that waits can change what it leaves out, and the two would add up to a time that neither showed.
 */
const whenOf = ({
  when,
  zone,
}: Pick<typeof ScheduleTools.ChangeSchedule.parametersSchema.Type, "when" | "zone">) =>
  when === undefined ? zone && zoneWords(zone) : whenWords(when, zone ? clocksOf(zone) : ownClocks);

/** A call in words. Every param is in `on`, `words` or `rest`. */
export interface CallView extends Verbs {
  readonly title: string;
  /** What the agent is doing while it runs: "Searching the web". */
  readonly doing: string;
  /**
   * The exact name of a tool goodbots has no words of its own for, as two names can read alike, and whether the title
   * gives it in words.
   */
  readonly others?: { readonly name: string; readonly inTitle: boolean } | undefined;
  /** What it acts on, when the title doesn't say it whole. */
  readonly on?: string | undefined;
  /** What it sends or keeps, to read as its reader will. */
  readonly words?: string | undefined;
  readonly rest: ReadonlyArray<Field>;
}

/** A call and who makes it. */
export interface Asked {
  readonly call: Pick<ToolCall, "name" | "params">;
  /** An agent goodbots doesn't run: its tool may share a name with one of goodbots' and do something else. */
  readonly isOutside: boolean;
  /** What made it ask, when it did. */
  readonly ruledBy?: RuledBy | undefined;
  /** The outside text its thread had read before the call. */
  readonly read?: Origins | undefined;
  /** What its thread had been given with outside text behind it. */
  readonly given?: AllGiven | undefined;
}

/** What the words need besides the call: its project, and the memory or the schedule it names. */
export interface Around {
  readonly project: Pick<Project, "title"> | undefined;
  readonly memory: Pick<Memory, "text"> | undefined;
  readonly schedule: Pick<Schedule, "title"> | undefined;
  /** Where the connection its tool is of leads, when that is on the web. */
  readonly address?: string | undefined;
}

/** The memory `call` forgets, when that is what it does. */
export const forgets = ({ call }: Pick<Approval, "call">) =>
  call.name === MemoryTools.Forget.name
    ? Option.map(
        Schema.decodeUnknownOption(MemoryTools.Forget.parametersSchema)(call.params),
        ({ id }) => id,
      )
    : Option.none();

const naming = Schema.decodeUnknownOption(ScheduleTools.EndSchedule.parametersSchema);

/** The schedule `call` changes or ends, when that is what it does. */
export const changesSchedule = ({ call }: Pick<Approval, "call">) =>
  call.name === ScheduleTools.ChangeSchedule.name || call.name === ScheduleTools.EndSchedule.name
    ? Option.map(naming(call.params), ({ id }) => id)
    : Option.none();

/** What a call of a connection's tool does, when goodbots knows the service at `address`. */
const verbsOf = (name: string, address: string | undefined) =>
  Option.flatMap(
    Option.all({ url: Option.fromUndefinedOr(address), parts: partsOf(name) }),
    ({ url, parts }) => verbsAt(url, parts.tool),
  );

const run: Verbs = { approve: "Run", decline: "Don't run" };

/**
 * A tool goodbots didn't write, with its name in words when it has them. An outside agent's keeps its exact name: goodbots
 * doesn't know whose it is.
 */
const unknown = (
  name: string,
  params: Schema.Json,
  isOutside: boolean,
  address: string | undefined,
): CallView => {
  const named = isOutside ? undefined : toolWords(name);

  // No name can hold a "·", so none reads as goodbots' own words, as `search-the-web` alone would.
  const title = named && `${named.words} · ${named.of ?? "your tool"}`;

  return {
    title: title ?? "Run",
    others: { name: exact(name), inTitle: title !== undefined },
    doing: `Running ${title ?? exact(name)}`,
    rest: restOf(params),
    ...(isOutside ? run : Option.getOrElse(verbsOf(name, address), () => run)),
  };
};

const readPage = (
  params: typeof WebTools.WebFetch.parametersSchema.Type,
  ruledBy: RuledBy | undefined,
): Omit<CallView, "rest"> => ({
  title: `Read a page on ${new URL(params.url).host}`,
  doing: `Reading a page on ${new URL(params.url).host}`,
  // The whole address, never shortened: it is what you approve.
  on: readable(params.url),
  // A page's link on a new site allows the site, not only this page.
  ...(ruledBy !== undefined && RuledBy.guards.NewSite(ruledBy)
    ? { approve: `Allow ${ruledBy.site} for this thread`, decline: "Don't allow" }
    : { approve: "Read page", decline: "Don't read" }),
});

/** goodbots' own tools in words. Params a tool refuses give nothing, so they show as an unknown tool's do. */
const own = (
  name: string,
  params: Schema.Json,
  ruledBy: RuledBy | undefined,
  { project, memory, schedule }: Around,
): Option.Option<CallView> => {
  const theProject = project === undefined ? "the project" : readable(project.title);

  const readers =
    project === undefined ? "For every thread" : `For the threads in ${readable(project.title)}`;

  return Match.value(name).pipe(
    Match.when(ProjectTools.SetProjectStatus.name, () =>
      Option.map(
        Schema.decodeUnknownOption(ProjectTools.SetProjectStatus.parametersSchema)(params),
        ({ status }): CallView => ({
          title: `Set the status of ${theProject}`,
          doing: `Setting the status of ${theProject}`,
          words: readable(status),
          rest: restOf(params, ["status"]),
          approve: "Set status",
          decline: "Don't set",
        }),
      ),
    ),
    Match.when(WebTools.WebFetch.name, () =>
      Option.map(
        Schema.decodeUnknownOption(WebTools.WebFetch.parametersSchema)(params),
        (page): CallView => ({ ...readPage(page, ruledBy), rest: restOf(params, ["url"]) }),
      ),
    ),
    // The search tool is made anew each year, so only its name is fixed.
    Match.when("WebSearch", () =>
      Option.map(
        Schema.decodeUnknownOption(Schema.Struct({ query: Schema.NonEmptyString }))(params),
        ({ query }): CallView => ({
          title: "Search the web",
          doing: "Searching the web",
          words: readable(query),
          rest: restOf(params, ["query"]),
          approve: "Search",
          decline: "Don't search",
        }),
      ),
    ),
    Match.when(ResultTools.ReadResult.name, () =>
      Option.some<CallView>({
        title: "Read more of a long result",
        doing: "Reading more of a long result",
        rest: restOf(params),
        approve: "Read more",
        decline: "Don't read",
      }),
    ),
    Match.when(ResultTools.ReadFile.name, () =>
      Option.some<CallView>({
        title: "Read more of a file you sent",
        doing: "Reading more of a file",
        rest: restOf(params),
        approve: "Read more",
        decline: "Don't read",
      }),
    ),
    Match.when(MemoryTools.Remember.name, () =>
      Option.map(
        Schema.decodeUnknownOption(MemoryTools.Remember.parametersSchema)(params),
        ({ text, scope }): CallView => ({
          title: "Remember this",
          doing: "Remembering something",
          on: scope === "global" ? "For every thread" : readers,
          words: readable(text),
          rest: restOf(params, ["text", "scope"]),
          approve: "Remember",
          decline: "Don't remember",
        }),
      ),
    ),
    Match.when(MemoryTools.Forget.name, () =>
      Option.some<CallView>({
        title: "Forget a memory",
        doing: "Forgetting a memory",
        words: memory && readable(memory.text),
        // Its id says nothing beside its words; without them it is all there is.
        rest: restOf(params, memory === undefined ? [] : ["id"]),
        approve: "Forget",
        // "Don't forget" would read as a reminder.
        decline: "Keep it",
      }),
    ),
    Match.when(ScheduleTools.AddSchedule.name, () =>
      Option.map(
        Schema.decodeUnknownOption(ScheduleTools.AddSchedule.parametersSchema)(params),
        ({ title, ask, when, zone }): CallView => ({
          title: "Add a schedule",
          doing: "Adding a schedule",
          on: `${readable(title)}. ${whenWords(when, zone ? clocksOf(zone) : "in your time zone")}`,
          words: readable(ask),
          rest: restOf(params, ["title", "ask", ...whenParams(when)]),
          approve: "Add schedule",
          decline: "Don't add",
        }),
      ),
    ),
    Match.when(ScheduleTools.ChangeSchedule.name, () =>
      Option.map(
        Schema.decodeUnknownOption(ScheduleTools.ChangeSchedule.parametersSchema)(params),
        ({ ask, ...given }): CallView => ({
          title: "Change a schedule",
          doing: "Changing a schedule",
          on:
            [schedule && readable(schedule.title), whenOf(given)].filter(Boolean).join(". ") ||
            undefined,
          words: ask && readable(ask),
          rest: restOf(params, [
            "ask",
            ...whenParams(given.when),
            ...(schedule === undefined ? [] : ["id"]),
          ]),
          approve: "Change schedule",
          decline: "Don't change",
        }),
      ),
    ),
    Match.when(ScheduleTools.EndSchedule.name, () =>
      Option.some<CallView>({
        title: "End a schedule",
        doing: "Ending a schedule",
        on: schedule && readable(schedule.title),
        rest: restOf(params, schedule === undefined ? [] : ["id"]),
        approve: "End schedule",
        decline: "Keep it",
      }),
    ),
    Match.when(ScheduleTools.ListSchedules.name, () =>
      Option.some<CallView>({
        title: "Look at its schedules",
        doing: "Looking at its schedules",
        rest: restOf(params),
        approve: "Look",
        decline: "Don't look",
      }),
    ),
    Match.orElse(() => Option.none()),
  );
};

/** A call in words. */
export const callView = ({ call, isOutside, ruledBy }: Asked, around: Around): CallView => {
  const params = jsonOf(call.params);

  const view = Option.getOrElse(
    isOutside ? Option.none() : own(call.name, params, ruledBy, around),
    () => unknown(call.name, params, isOutside, around.address),
  );

  // What you decide is whether the agent goes on, not only this call.
  return ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy)
    ? { ...view, approve: "Keep going", decline: "Stop here" }
    : view;
};

/** What an agent goodbots runs is doing while `call` runs. It knows nothing around it. */
export const callDoing = (call: Asked["call"]) =>
  callView(
    { call, isOutside: false },
    { project: undefined, memory: undefined, schedule: undefined },
  ).doing;

/** A call in one line, for a list of what happened. */
export interface CallLine extends Pick<CallView, "title" | "others"> {
  /** What it sends, keeps or acts on. */
  readonly detail: string | undefined;
}

export const callLine = (asked: Asked, around: Around): CallLine => {
  const { title, others, words, on } = callView(asked, around);

  return {
    title,
    others,
    // goodbots has no words for what another's tool acts on: its params say it.
    detail: words ?? on ?? (others && paramsInLine(jsonOf(asked.call.params))),
  };
};
