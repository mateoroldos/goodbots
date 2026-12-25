import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { WebTools } from "@goodbots/core/web-tools";
import type { Approval, ToolCall } from "@goodbots/domain/approval";
import type { Memory } from "@goodbots/domain/memory";
import type { Project } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import { Match, Option, Schema } from "effect";
import { exact, readable } from "#lib/text/agent-text.ts";
import type { Field } from "#lib/tools/params.ts";
import { jsonOf, restOf } from "#lib/tools/params.ts";
import { toolWords } from "#lib/tools/tool-words.ts";

/** A call in words. Every param is in `on`, `words` or `rest`. */
export interface CallView {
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
  /** What the two buttons say. */
  readonly approve: string;
  readonly decline: string;
}

/** A call and who makes it. */
export interface Asked {
  readonly call: Pick<ToolCall, "name" | "params">;
  /** An agent goodbots doesn't run: its tool may share a name with one of goodbots' and do something else. */
  readonly isOutside: boolean;
  /** What made it ask, when it did. */
  readonly ruledBy?: RuledBy | undefined;
  /** Whether its thread had read outside text before the call. */
  readonly readOutside?: true | undefined;
}

/** What the words need besides the call: its project, and the memory a Forget names. */
export interface Around {
  readonly project: Pick<Project, "title"> | undefined;
  readonly memory: Pick<Memory, "text"> | undefined;
}

/** The memory `call` forgets, when that is what it does. */
export const forgets = ({ call }: Pick<Approval, "call">) =>
  call.name === MemoryTools.Forget.name
    ? Option.map(
        Schema.decodeUnknownOption(MemoryTools.Forget.parametersSchema)(call.params),
        ({ id }) => id,
      )
    : Option.none();

/**
 * A tool goodbots didn't write, with its name in words when it has them. An outside agent's keeps its exact name: goodbots
 * doesn't know whose it is.
 */
const unknown = (name: string, params: Schema.Json, isOutside: boolean): CallView => {
  const named = isOutside ? undefined : toolWords(name);

  // No name can hold a "·", so none reads as goodbots' own words, as `search-the-web` alone would.
  const title = named && `${named.words} · ${named.of ?? "your tool"}`;

  return {
    title: title ?? "Run",
    others: { name: exact(name), inTitle: title !== undefined },
    doing: `Running ${title ?? exact(name)}`,
    rest: restOf(params),
    approve: "Run",
    decline: "Don't run",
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
  { project, memory }: Around,
): Option.Option<CallView> => {
  const theProject = project === undefined ? "the project" : readable(project.title);

  const readers =
    project === undefined ? "For every thread" : `For the threads in ${readable(project.title)}`;

  return Match.value(name).pipe(
    Match.when(ProjectTools.SetProjectStatus.name, () =>
      Option.map(
        Schema.decodeUnknownOption(ProjectTools.SetProjectStatus.parametersSchema)(params),
        ({ status }): CallView => ({
          title: `Set ${theProject}'s status`,
          doing: `Setting ${theProject}'s status`,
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
    Match.orElse(() => Option.none()),
  );
};

/** A call in words. */
export const callView = ({ call, isOutside, ruledBy }: Asked, around: Around): CallView => {
  const params = jsonOf(call.params);

  const view = Option.getOrElse(
    isOutside ? Option.none() : own(call.name, params, ruledBy, around),
    () => unknown(call.name, params, isOutside),
  );

  // What you decide is whether the agent goes on, not only this call.
  return ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy)
    ? { ...view, approve: "Keep going", decline: "Stop here" }
    : view;
};

/** What an agent goodbots runs is doing while `call` runs. It knows no project and no memory. */
export const callDoing = (call: Asked["call"]) =>
  callView({ call, isOutside: false }, { project: undefined, memory: undefined }).doing;

/** A call in one line, for a list of what happened. */
export interface CallLine extends Pick<CallView, "title" | "others"> {
  /** What it sends, keeps or acts on. */
  readonly detail: string | undefined;
}

/** The most characters of a call's params that one line shows. */
const paramChars = 200;

/** A call that went ahead without asking in one line, with its params as they were sent: you didn't see them before. */
export const unaskedLine = (call: Asked["call"]): CallLine => {
  const { title, others } = callView(
    { call, isOutside: false },
    { project: undefined, memory: undefined },
  );

  const params = exact(JSON.stringify(jsonOf(call.params)));

  return {
    title,
    others,
    detail: params.length > paramChars ? `${params.slice(0, paramChars)}…` : params,
  };
};

export const callLine = (asked: Asked, around: Around): CallLine => {
  const { title, others, words, on } = callView(asked, around);

  return { title, others, detail: words ?? on };
};
