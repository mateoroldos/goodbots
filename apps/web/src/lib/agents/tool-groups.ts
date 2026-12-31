import type { ToolProblem } from "@goodbots/domain/tool-problem";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Rule } from "@goodbots/domain/rule";
import type { Warning } from "@goodbots/domain/settings";
import { readable } from "#lib/text/agent-text.ts";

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

/** Tools that touch the same thing. */
export interface ToolGroup<T extends Tool = Tool> {
  readonly kind: "web" | "memory" | "instructions" | "schedules" | "projects" | "other";
  readonly title: string;
  readonly tools: ReadonlyArray<
    T & {
      /** What it does: "Search with Exa". */
      readonly does: string;
      /** What else decides whether it asks, when something does. */
      readonly note: string | undefined;
      /** Whether goodbots.yaml decides, whatever line the agent's file has. */
      readonly isFixed: boolean;
    }
  >;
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

const noteOf = ({ name, rule, install }: Tool) => {
  if (install === "sets") {
    return "Set in goodbots.yaml";
  }

  return name === "WebFetch" && (rule === "allow" || rule === "ask-after-outside")
    ? "A new site always asks"
    : undefined;
};

const worded = <T extends Tool>(tool: T, words: string) => ({
  ...tool,
  does: tool.service === undefined ? words : `${words} with ${tool.service}`,
  note: noteOf(tool),
  isFixed: tool.install === "unreadable" || (tool.install === "sets" && tool.rule === "never"),
});

/** The tools of each source outside goodbots, and what is wrong there, yours first. */
export const toolSources = <T extends Tool, P extends Pick<ToolProblem, "source">>(
  tools: ReadonlyArray<T>,
  problems: ReadonlyArray<P>,
) => {
  const given = tools.flatMap((tool) =>
    tool.source
      ? [
          {
            ...worded(tool, tool.name),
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
