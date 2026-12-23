import type { Rule } from "@goodbots/domain/rule";

/** A tool as an agent's page reads it. */
export interface Tool {
  readonly name: string;
  readonly rule: Rule;
  /** The service that runs it, when it is one you set up. */
  readonly service: string | undefined;
  /** Whether goodbots.yaml sets the rule, or can't be read. */
  readonly install: "sets" | "unreadable" | undefined;
}

/** Tools that touch the same thing. */
export interface ToolGroup<T extends Tool = Tool> {
  readonly kind: "web" | "memory" | "projects" | "other";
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
  { kind: "projects", title: "Projects", words: { SetProjectStatus: "Set the status" } },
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
  if (install === "unreadable" && rule !== "never") {
    return "goodbots.yaml's rules can't be read";
  }

  if (install === "sets") {
    return "Set in goodbots.yaml";
  }

  return name === "WebFetch" && (rule === "allow" || rule === "ask-after-outside")
    ? "A new site always asks"
    : undefined;
};

/** An agent's tools by what they touch. One goodbots has no words for goes last, by its name. */
export const toolGroups = <T extends Tool>(
  tools: ReadonlyArray<T>,
): ReadonlyArray<ToolGroup<T>> => {
  const worded = (tool: T, words: string) => ({
    ...tool,
    does: tool.service === undefined ? words : `${words} with ${tool.service}`,
    note: noteOf(tool),
    isFixed: tool.install === "unreadable" || (tool.install === "sets" && tool.rule === "never"),
  });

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
    tools: tools.flatMap((tool) => (names.has(tool.name) ? [] : [worded(tool, tool.name)])),
  };

  return [...known, other].filter(({ tools }) => tools.length > 0);
};
