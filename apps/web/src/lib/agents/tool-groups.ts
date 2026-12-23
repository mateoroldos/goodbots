/** What an agent can use, in words. */
export interface ToolGroup {
  readonly kind: "web" | "memory" | "projects" | "other";
  readonly title: string;
  /** What its tools do: "Search with Exa, read a page". */
  readonly does: string;
  /** What it does on its own and what it asks first. */
  readonly rule: string;
}

interface Tool {
  readonly name: string;
  readonly rule: "allow" | "ask";
  readonly service: string | undefined;
}

const groups = [
  {
    kind: "web",
    title: "Web",
    tools: { WebSearch: "search", WebFetch: "read a page" },
  },
  { kind: "memory", title: "Memory", tools: { Remember: "remember", Forget: "forget" } },
  { kind: "projects", title: "Projects", tools: { SetProjectStatus: "set the status" } },
] as const;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the rules of tools that do `does` come to. A page on a site new to a thread asks, whatever its rule. */
const ruleOf = (tools: ReadonlyArray<Tool & { readonly does: string }>) => {
  const asking = tools.flatMap(({ rule, does }) => (rule === "ask" ? [`to ${does}`] : []));

  if (asking.length === tools.length) {
    return "Asks first";
  }

  const readsPages = tools.some(({ name, rule }) => name === "WebFetch" && rule === "allow");
  const asks = [...asking, ...(readsPages ? ["for a new site"] : [])];

  return asks.length === 0 ? "On its own" : `On its own, asks ${asks.join(" and ")}`;
};

/** An agent's tools by what they touch. One goodbots has no words for stands alone, by its name. */
export const toolGroups = (tools: ReadonlyArray<Tool>): ReadonlyArray<ToolGroup> => {
  const known = groups.flatMap(({ kind, title, tools: words }) => {
    const own = Object.entries(words).flatMap(([name, does]) =>
      tools.flatMap((tool) => (tool.name === name ? [{ ...tool, does }] : [])),
    );

    const does = own
      .map(({ does, service }) => (service === undefined ? does : `${does} with ${service}`))
      .join(", ");

    return own.length === 0 ? [] : [{ kind, title, does: capital(does), rule: ruleOf(own) }];
  });

  const worded = new Set<string>(groups.flatMap(({ tools: words }) => Object.keys(words)));

  const others = tools.flatMap(({ name, rule, service }) =>
    worded.has(name)
      ? []
      : [
          {
            kind: "other" as const,
            title: name,
            does: service === undefined ? "" : `With ${service}`,
            rule: rule === "ask" ? "Asks first" : "On its own",
          },
        ],
  );

  return [...known, ...others];
};
