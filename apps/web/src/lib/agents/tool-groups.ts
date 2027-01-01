import { partsOf } from "@goodbots/domain/connection";
import type { ToolProblem } from "@goodbots/domain/tool-problem";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Rule } from "@goodbots/domain/rule";
import type { Warning } from "@goodbots/domain/settings";
import { Option, String, Struct } from "effect";
import { readable } from "#lib/text/agent-text.ts";
import type { ShownProblem } from "#lib/tools/shown-problem.ts";

/** A tool as an agent's page reads it. */
export interface Tool {
  readonly name: string;
  readonly rule: Rule;
  /** The service that runs it, when it is one you set up. */
  readonly service: string | undefined;
  /** What a source outside goodbots says of it. */
  readonly source:
    | { readonly name: string; readonly description: string; readonly from: string }
    | undefined;
  /** Whether goodbots.yaml sets the rule, or can't be read. */
  readonly install: "sets" | "unreadable" | undefined;
}

/** How a page says a tool. */
interface Said {
  /** What it does, "Search with Exa", or the name its connection gives it. */
  readonly does: string;
  /** What else decides whether it asks, when something does. */
  readonly note: string | undefined;
  /** Whether goodbots.yaml decides, whatever line the agent's file has. */
  readonly isFixed: boolean;
}

/** A tool in a group, with the line in the agent's file that sets it apart. */
export interface GroupedTool extends Tool, Said {
  readonly own: Rule | undefined;
  readonly inherited: Rule;
  /** What its source says of it, outside goodbots. */
  readonly description?: string;
  /** Its file, when you wrote it. */
  readonly file?: string | undefined;
}

/** Tools that touch the same thing. */
export interface ToolGroup<T extends Tool = Tool> {
  readonly kind: "web" | "memory" | "instructions" | "schedules" | "projects" | "other";
  readonly title: string;
  readonly tools: ReadonlyArray<T & Said>;
}

const groups = [
  { kind: "web", title: "Web", words: { WebSearch: "Search", WebFetch: "Read a page" } },
  { kind: "memory", title: "Memory", words: { Remember: "Remember", Forget: "Forget" } },
  {
    kind: "instructions",
    title: "Instructions",
    words: { ChangeInstructions: "Change its own when you ask" },
  },
  {
    kind: "schedules",
    title: "Schedules",
    words: {
      AddSchedule: "Add",
      ChangeSchedule: "Change",
      EndSchedule: "End",
      ListSchedules: "Look at its own",
    },
  },
  {
    kind: "projects",
    title: "Projects",
    words: {
      SetProjectStatus: "Set the status",
      ReadBoard: "Look at the Board",
      AddTasks: "Add tasks",
      ChangeTask: "Change a task",
      RemoveTask: "Remove a task",
      AddLink: "Add a link",
      RemoveLink: "Remove a link",
    },
  },
] as const;

/** Each rule in words. */
export const ruleWords = {
  allow: "On its own",
  "ask-after-outside": "Asks after outside text",
  ask: "Asks first",
  never: "Never",
} as const satisfies Record<Rule, string>;

/** What a tool's line says, or for no line the rule it then has: "Default: asks first". */
export const lineWords = (own: Rule | undefined, inherited: Rule) => {
  if (own !== undefined) {
    return ruleWords[own];
  }

  const words = ruleWords[inherited];

  return `Default: ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
};

/** Each rule in words, for one tool and for more. An agent does the rest on its own. */
const standing = {
  ask: ["asks first", "ask first"],
  "ask-after-outside": ["asks after outside text", "ask after outside text"],
  never: ["not allowed", "not allowed"],
} as const satisfies Record<Exclude<Rule, "allow">, readonly [string, string]>;

/** A tool, as far as the words for a group go by it. */
type Counted = Pick<Tool, "rule"> & { readonly name?: string };

/** Whether it reads pages without asking, but for a site that is new to the thread. */
const asksForNewSites = ({ name, rule }: Counted) =>
  name === "WebFetch" && (rule === "allow" || rule === "ask-after-outside");

/** Those that don't go on their own, by rule: "17 ask first", "1 not allowed". */
const heldWords = (tools: ReadonlyArray<Counted>) => {
  const all = tools.length;

  const held = Struct.keys(standing).flatMap((rule) => {
    const count = tools.filter((tool) => tool.rule === rule).length;
    const [one, more] = standing[rule];

    if (count === 0) {
      return [];
    }

    if (count === all) {
      return [all === 1 ? one : more];
    }

    return [`${count} ${count === 1 ? one : more}`];
  });

  return tools.some(asksForNewSites) ? [...held, "asks for new sites"] : held;
};

/** How many tools there are and how they stand: "7 tools, 1 asks first". */
export const groupWords = (tools: ReadonlyArray<Counted>) => {
  const all = tools.length;
  const held = heldWords(tools);

  return [
    all === 1 ? "1 tool" : `${all} tools`,
    ...(held.length > 0 ? held : [all === 1 ? "on its own" : "on their own"]),
  ].join(", ");
};

/** The same without how many there are, for what an agent does with them: "On its own", "17 ask first, 1 not allowed". */
export const briefWords = (tools: ReadonlyArray<Counted>) => {
  const [first] = tools;

  const isOneRule = tools.every(({ rule }) => rule === first?.rule);

  // Under one rule they are spoken of as one: "Asks first".
  const spoken = isOneRule
    ? tools.filter((tool) => tool === (tools.find(asksForNewSites) ?? first))
    : tools;

  const held = heldWords(spoken);

  return held.length === 0 ? ruleWords.allow : String.capitalize(held.join(", "));
};

/** How a source outside goodbots stands, with what is wrong there: "On its own, 1 not working". */
export const sourceWords = (
  tools: ReadonlyArray<Counted>,
  problems: ReadonlyArray<Pick<ShownProblem, "isLimit">>,
) => {
  const broken = problems.filter(({ isLimit }) => !isLimit).length;

  if (tools.length === 0) {
    return broken === 0 ? undefined : "Not working";
  }

  return broken === 0 ? briefWords(tools) : `${briefWords(tools)}, ${broken} not working`;
};

/** Those with a line of their own first, in the order they come. */
export const setApartFirst = <T extends Pick<GroupedTool, "own">>(tools: ReadonlyArray<T>) =>
  tools.toSorted((one, other) => Number(one.own === undefined) - Number(other.own === undefined));

const noteOf = ({ name, rule, install }: Tool) => {
  if (install === "sets") {
    return "Set in goodbots.yaml";
  }

  return asksForNewSites({ name, rule }) ? "A new site always asks" : undefined;
};

const worded = <T extends Tool>(tool: T, words: string) => ({
  ...tool,
  does: tool.service === undefined ? words : `${words} with ${tool.service}`,
  note: noteOf(tool),
  isFixed: tool.install === "unreadable" || (tool.install === "sets" && tool.rule === "never"),
});

/** A connection's rule for all its tools, as you change it in one place. */
export const connectionRule = (
  connection: string,
  {
    reading,
    ...rule
  }: Pick<GroupedTool, "name" | "rule" | "own" | "inherited" | "install"> & {
    /** The rule for its tools that only read. */
    readonly reading: Rule;
  },
) => ({
  ...worded({ ...rule, service: undefined, source: undefined }, `All of ${connection}`),
  /** What its line doesn't cover, when it asks: a tool that only reads. */
  asks:
    (rule.rule === "ask" || rule.rule === "ask-after-outside") &&
    (reading === "allow" || reading === "never")
      ? `This is for the tools that change something. Those ${connection} says only read ${reading === "allow" ? "go on without asking" : "are not allowed"}, unless one has a rule of its own.`
      : undefined,
});

export type ConnectionRule = ReturnType<typeof connectionRule>;

/** The tools of each source outside goodbots, and what is wrong there, yours first. */
export const toolSources = <T extends Tool, P extends Pick<ToolProblem, "source">>(
  tools: ReadonlyArray<T>,
  problems: ReadonlyArray<P>,
) => {
  const given = tools.flatMap((tool) =>
    tool.source
      ? [
          {
            ...worded(
              tool,
              Option.match(partsOf(tool.name), {
                onNone: () => tool.name,
                onSome: ({ tool }) => tool,
              }),
            ),
            source: tool.source,
            description: tool.source.description,
            file: tool.source.name === ownTools ? tool.source.from : undefined,
          },
        ]
      : [],
  );

  const sources = new Set([
    ...given.map((tool) => tool.source.name),
    ...problems.map(({ source }) => source),
  ]);

  return [...sources]
    .toSorted((a, b) => Number(b === ownTools) - Number(a === ownTools))
    .map((source) => ({
      source,
      title: source === ownTools ? "Your tools" : source,
      tools: given.filter((tool) => tool.source.name === source),
      problems: problems.filter((problem) => problem.source === source),
    }));
};

/** An agent's tools of goodbots' own by what they touch. One goodbots has no words for goes last, by its name. */
export const toolGroups = <T extends Tool>(
  tools: ReadonlyArray<T>,
): ReadonlyArray<ToolGroup<T>> => {
  const known = groups.map(({ kind, title, words }) => ({
    kind,
    title,
    tools: Object.entries(words).flatMap(([name, does]) =>
      tools.flatMap((tool) => (tool.name === name ? [worded(tool, does)] : [])),
    ),
  }));

  const names = new Set<string>(groups.flatMap(({ words }) => Object.keys(words)));

  const other = {
    kind: "other" as const,
    title: "Other",
    tools: tools.flatMap((tool) =>
      names.has(tool.name) || tool.source ? [] : [worded(tool, tool.name)],
    ),
  };

  return [...known, other].filter(({ tools }) => tools.length > 0);
};

/** How many faults a page lists, and how much of each and of a name from the file, so what is wrong stays in sight. */
const most = 5;
const faultChars = 200;
const nameChars = 60;

const cut = (text: string, chars: number) =>
  text.length > chars ? `${text.slice(0, chars)}…` : text;

/**
 * What goodbots can't tell in goodbots.yaml, each as a sentence with its line, and what that costs until you fix it: its
 * rules can't be read, or no version holds it, as a secret may be there.
 */
export const settingsFaults = (warnings: ReadonlyArray<Warning>) => {
  const faults = warnings.flatMap(({ field, line, message, hidesRules, mayHoldSecret }) => {
    if (!hidesRules && !mayHoldSecret) {
      return [];
    }

    const name = field && cut(readable(field), nameChars);
    const place = [line && `line ${line}`, name].filter(Boolean).join(", ");
    const said = readable(place === "" ? message : `${place}: ${message}`);

    return [cut(`${said.charAt(0).toUpperCase()}${said.slice(1)}`, faultChars)];
  });

  const more = faults.length - most;

  return {
    lines: more > 0 ? [...faults.slice(0, most), `${more} more, in the server log`] : faults,
    hideRules: warnings.some(({ hidesRules }) => hidesRules),
    stopVersions: warnings.some(({ mayHoldSecret }) => mayHoldSecret),
  };
};
