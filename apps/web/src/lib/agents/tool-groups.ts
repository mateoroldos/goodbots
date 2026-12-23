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
  readonly rule: "allow" | "ask-after-outside" | "ask";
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

/** What one rule comes to. */
const alone = {
  allow: "On its own",
  "ask-after-outside": "Asks after outside text",
  ask: "Asks first",
} as const satisfies Record<Tool["rule"], string>;

/** What the rules of tools that do `does` come to. A page on a site new to a thread asks, whatever its rule. */
const ruleOf = (tools: ReadonlyArray<Tool & { readonly does: string }>) => {
  const doing = (wanted: Tool["rule"]) =>
    tools.flatMap(({ rule, does }) => (rule === wanted ? [`to ${does}`] : []));

  const asking = doing("ask");
  const after = doing("ask-after-outside");

  if (asking.length === tools.length) {
    return alone.ask;
  }

  const newSite = tools.some(({ name, rule }) => name === "WebFetch" && rule !== "ask")
    ? ["for a new site"]
    : [];

  if (after.length === tools.length) {
    return [alone["ask-after-outside"], ...newSite].join(", and ");
  }

  const always = [...asking, ...newSite].join(" and ");
  const later = after.join(" and ");

  if (later === "") {
    return always === "" ? alone.allow : `${alone.allow}, asks ${always}`;
  }

  return always === ""
    ? `${alone.allow}, asks ${later} after outside text`
    : `${alone.allow}, asks ${always}, and after outside text ${later}`;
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
            rule: alone[rule],
          },
        ],
  );

  return [...known, ...others];
};
