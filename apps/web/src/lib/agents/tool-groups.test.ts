import { expect, it } from "vitest";
import { lineWords, toolGroups } from "#lib/agents/tool-groups.ts";

type Tool = Parameters<typeof toolGroups>[0][number];

const tool = (name: string, tool: Partial<Tool> = {}): Tool => ({
  name,
  rule: "allow",
  service: undefined,
  install: undefined,
  ...tool,
});

const said = (...tools: ReadonlyArray<Tool>) =>
  toolGroups(tools).map(
    ({ title, tools }) =>
      `${title}: ${tools.map(({ does, note }) => (note === undefined ? does : `${does} (${note})`)).join(", ")}`,
  );

it("says what an agent can use by what it touches, and names a tool it has no words for", () => {
  expect(
    said(
      tool("SendEmail", { service: "Gmail" }),
      tool("SetProjectStatus"),
      tool("Remember"),
      tool("Forget"),
      tool("WebSearch", { service: "Exa" }),
    ),
  ).toEqual([
    "Web: Search with Exa",
    "Memory: Remember, Forget",
    "Projects: Set the status",
    "Other: SendEmail with Gmail",
  ]);
});

it("says that a page on a new site asks, unless every page does or none is read", () => {
  const rules = ["allow", "ask-after-outside", "ask", "never"] as const;

  expect(rules.flatMap((rule) => said(tool("WebFetch", { rule })))).toEqual([
    "Web: Read a page (A new site always asks)",
    "Web: Read a page (A new site always asks)",
    "Web: Read a page",
    "Web: Read a page",
  ]);
});

it("says when goodbots.yaml sets a rule, or can't be read", () => {
  expect(
    said(
      tool("Remember", { rule: "never", install: "sets" }),
      tool("Forget", { rule: "ask", install: "unreadable" }),
    ),
  ).toEqual([
    "Memory: Remember (Set in goodbots.yaml), Forget (goodbots.yaml's rules can't be read)",
  ]);
});

it("leaves a rule to goodbots.yaml when no line in the agent's file would change what the tool does", () => {
  const [memory] = toolGroups([
    tool("Remember", { rule: "ask", install: "sets" }),
    tool("Forget", { rule: "never", install: "sets" }),
  ]);

  const [web] = toolGroups([
    tool("WebSearch", { rule: "ask", install: "unreadable" }),
    // The agent's own, which holds whatever goodbots.yaml says.
    tool("WebFetch", { rule: "never" }),
  ]);

  expect([memory, web].map((group) => group?.tools.map(({ isFixed }) => isFixed))).toEqual([
    [false, true],
    [true, false],
  ]);
});

it("says the rule a tool has without a line of its own", () => {
  expect([lineWords("allow", "ask"), lineWords(undefined, "ask")]).toEqual([
    "On its own",
    "Default: asks first",
  ]);
});
