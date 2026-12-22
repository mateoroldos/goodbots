import { MemoryTools } from "@goodbots/core/memory-tools";
import { ProjectTools } from "@goodbots/core/project-tools";
import { ResultTools } from "@goodbots/core/result-tools";
import { WebTools } from "@goodbots/core/web-tools";
import type { Approval, ToolCall } from "@goodbots/domain/approval";
import type { Memory } from "@goodbots/domain/memory";
import type { Project } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import { Array, Match, Option, Predicate, Record, Schema, String } from "effect";
import { exact, readable } from "#lib/text/agent-text.ts";

/** A param's value for reading. Its text is an agent's: render it as text, never as HTML or a link. */
export type Shown =
  | { readonly kind: "text"; readonly text: string }
  /** Nothing is there: null, or an empty text, list or object. */
  | { readonly kind: "nothing"; readonly text: string }
  | { readonly kind: "list"; readonly items: ReadonlyArray<Shown> }
  | { readonly kind: "fields"; readonly fields: ReadonlyArray<Field> }
  /** Nested too deep to lay out, so as it is. */
  | { readonly kind: "json"; readonly text: string };

export interface Field {
  readonly label: string;
  readonly value: Shown;
}

/** A call in words. Every param is in `on`, `words` or `rest`. */
export interface CallView {
  readonly title: string;
  /** The exact name of the tool the title ends with, when goodbots has no words for it. */
  readonly tool?: string | undefined;
  /** What it acts on, when the title doesn't say it whole. */
  readonly on?: string | undefined;
  /** What it sends or keeps, to read as its reader will. */
  readonly words?: string | undefined;
  readonly rest: ReadonlyArray<Field>;
  /** What the two buttons say. */
  readonly approve: string;
  readonly decline: string;
}

/** Text in quotes when it is blank or spelt like a value that isn't text: without them it would read as that. */
const quotedIfUnclear = (text: string) =>
  /^(?:\s*|null|empty|true|false)$/.test(text) ? JSON.stringify(text) : text;

/** `file_path` and `filePath` read as "File path". A key that isn't such a name may be data, so it stays as written. */
const labelOf = (key: string) =>
  /^[a-z][a-zA-Z\d]*(_[a-z\d]+)*$/.test(key)
    ? String.capitalize(
        key
          .replaceAll("_", " ")
          .replaceAll(
            /([a-z\d])([A-Z])(?![A-Z])/g,
            (_, before: string, after: string) => `${before} ${after.toLowerCase()}`,
          ),
      )
    : quotedIfUnclear(readable(key));

/** How many levels of lists and objects are laid out: more leave no room for the words on a phone. */
const levels = 3;

export const isItems = (value: Schema.Json): value is Schema.JsonArray => Array.isArray(value);

export const isFields = (value: Schema.Json): value is Schema.JsonObject =>
  Predicate.isObject(value);

const shownOf = (value: Schema.Json, level = 0): Shown => {
  if (value === null) {
    return { kind: "nothing", text: "null" };
  }

  if (value === "") {
    return { kind: "nothing", text: "empty" };
  }

  if (!isItems(value) && !isFields(value)) {
    return {
      kind: "text",
      text: Predicate.isString(value) ? quotedIfUnclear(readable(value)) : `${value}`,
    };
  }

  if (Object.keys(value).length === 0) {
    return { kind: "nothing", text: "empty" };
  }

  if (level === levels) {
    return { kind: "json", text: exact(JSON.stringify(value, undefined, 2)) };
  }

  return isFields(value)
    ? { kind: "fields", fields: fieldsOf(value, level + 1) }
    : { kind: "list", items: Array.map(value, (item) => shownOf(item, level + 1)) };
};

/** Two names that would read alike, such as `filePath` and `file_path`, stay as written. */
const fieldsOf = (params: Schema.JsonObject, level = 0): ReadonlyArray<Field> => {
  const alike = Array.groupBy(Object.keys(params), labelOf);

  return Object.entries(params).map(([key, value]) => {
    const label = labelOf(key);

    return {
      label: alike[label]?.length === 1 ? label : quotedIfUnclear(readable(key)),
      value: shownOf(value, level),
    };
  });
};

/** The params but those named, which the view shows elsewhere. Params that aren't an object are one field. */
const restOf = (params: Schema.Json, elsewhere: ReadonlyArray<string> = []) =>
  isFields(params)
    ? fieldsOf(Record.filter(params, (_, key) => !elsewhere.includes(key)))
    : [{ label: "Params", value: shownOf(params) }];

/** A call and who makes it. */
export interface Asked {
  readonly call: Pick<ToolCall, "name" | "params">;
  /** An agent goodbots doesn't run: its tool may share a name with one of goodbots' and do something else. */
  readonly isOutside: boolean;
  /** What made it ask, when it did. */
  readonly ruledBy?: RuledBy | undefined;
}

/** Params as the JSON they arrived as, so one that isn't is a defect. */
export const jsonOf = Schema.decodeUnknownSync(Schema.Json);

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

/** A tool goodbots has no words for, by its exact name: another spelling could pass for another tool. */
const unknown = (name: string, params: Schema.Json): CallView => ({
  title: "Run",
  tool: exact(name),
  rest: restOf(params),
  approve: "Run",
  decline: "Don't run",
});

const readPage = (
  params: typeof WebTools.WebFetch.parametersSchema.Type,
  ruledBy: RuledBy | undefined,
): Omit<CallView, "rest"> => ({
  title: `Read a page on ${new URL(params.url).host}`,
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
  const readers =
    project === undefined ? "For every thread" : `For the threads in ${readable(project.title)}`;

  return Match.value(name).pipe(
    Match.when(ProjectTools.SetProjectStatus.name, () =>
      Option.map(
        Schema.decodeUnknownOption(ProjectTools.SetProjectStatus.parametersSchema)(params),
        ({ status }): CallView => ({
          title: `Set ${project === undefined ? "the project" : readable(project.title)}'s status`,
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

  return Option.getOrElse(isOutside ? Option.none() : own(call.name, params, ruledBy, around), () =>
    unknown(call.name, params),
  );
};

/** A call in one line, for a list of what happened. */
export interface CallLine extends Pick<CallView, "title" | "tool"> {
  /** What it sends, keeps or acts on. */
  readonly detail: string | undefined;
}

export const callLine = (asked: Asked, around: Around): CallLine => {
  const { title, tool, words, on } = callView(asked, around);

  return { title, tool, detail: words ?? on };
};
