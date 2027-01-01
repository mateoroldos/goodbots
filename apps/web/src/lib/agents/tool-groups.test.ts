import { expect, it } from "vitest";
import {
  connectionRule,
  groupWords,
  lineWords,
  settingsFaults,
  toolGroups,
  toolSources,
} from "#lib/agents/tool-groups.ts";

type Tool = Parameters<typeof toolGroups>[0][number];

const tool = (name: string, tool: Partial<Tool> = {}): Tool => ({
  name,
  rule: "allow",
  service: undefined,
  source: undefined,
  install: undefined,
  ...tool,
});

const from = (source: string, file = source) => ({
  source: { name: source, description: "Does it.", from: file },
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

const words = (...rules: ReadonlyArray<Tool["rule"]>) =>
  groupWords(rules.map((rule) => ({ rule })));

it("says how many tools there are, and how many don't go on their own", () => {
  expect([
    words("allow"),
    words("ask"),
    words("allow", "allow"),
    words("never", "never"),
    words("allow", "ask"),
    words("allow", "never", "ask-after-outside", "ask", "ask"),
  ]).toEqual([
    "1 tool, on its own",
    "1 tool, asks first",
    "2 tools, on their own",
    "2 tools, not allowed",
    "2 tools, 1 asks first",
    "5 tools, 2 ask first, 1 asks after outside text, 1 not allowed",
  ]);
});

const webWords = (rule: Tool["rule"], search: Tool["rule"] = rule) =>
  groupWords([
    { name: "WebSearch", rule: search },
    { name: "WebFetch", rule },
  ]);

it("says that an agent asks for a new site, unless every page asks or none is read", () => {
  expect([
    webWords("allow"),
    webWords("allow", "never"),
    webWords("ask-after-outside"),
    webWords("ask"),
    webWords("never"),
  ]).toEqual([
    "2 tools, asks for new sites",
    "2 tools, 1 not allowed, asks for new sites",
    "2 tools, ask after outside text, asks for new sites",
    "2 tools, ask first",
    "2 tools, not allowed",
  ]);
});

it("puts the tools of each source outside goodbots together, with what is wrong there, yours first", () => {
  const tools = [
    tool("Remember"),
    tool("linear__search", from("linear")),
    tool("create-invoice", from("tools/", "tools/create-invoice.ts")),
  ];

  const problems = [
    { source: "gmail" },
    { source: "tools/", file: "tools/pays.ts" },
    { source: "tools/" },
  ];

  expect(
    toolSources(tools, problems).map(({ title, tools, problems }) => [
      title,
      tools.map(({ does }) => does),
      problems.map(({ source, file }) => file ?? source),
    ]),
  ).toEqual([
    ["Your tools", ["create-invoice"], ["tools/pays.ts", "tools/"]],
    ["linear", ["search"], []],
    ["gmail", [], ["gmail"]],
  ]);
  expect(said(...tools)).toEqual(["Memory: Remember"]);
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

it("says when goodbots.yaml sets a rule", () => {
  expect(said(tool("Remember", { rule: "never", install: "sets" }))).toEqual([
    "Memory: Remember (Set in goodbots.yaml)",
  ]);
});

const fault = (
  field: string | undefined,
  line: number | undefined,
  hidesRules = true,
  mayHoldSecret = false,
) => ({
  field,
  line,
  message: "it is wrong",
  hidesRules,
  mayHoldSecret,
});

it("says which lines of goodbots.yaml it can't tell and what that costs, and leaves out what costs nothing", () => {
  expect(
    settingsFaults([
      fault("theme", 1, false),
      fault("Rules", 3),
      fault(undefined, 4),
      fault(undefined, undefined),
      fault("modle", 5, false, true),
    ]),
  ).toEqual({
    lines: [
      "Line 3, Rules: it is wrong",
      "Line 4: it is wrong",
      "It is wrong",
      "Line 5, modle: it is wrong",
    ],
    hideRules: true,
    stopVersions: true,
  });
  expect(settingsFaults([fault("modle", 5, false, true)]).hideRules).toBe(false);
});

it("keeps what is wrong in sight, however long a name in goodbots.yaml is, and says how many more there are", () => {
  const {
    lines: [long, hidden, ...rest],
  } = settingsFaults([
    fault("a".repeat(1000), 1),
    fault("Ru\u202eles", 2),
    ...Array.from({ length: 6 }, () => fault("Rules", 3)),
  ]);

  expect(long).toBe(`Line 1, ${"a".repeat(60)}…: it is wrong`);
  expect(hidden).toBe(String.raw`Line 2, Ru\u202eles: it is wrong`);
  expect(rest.slice(-2)).toEqual(["Line 3, Rules: it is wrong", "3 more, in the server log"]);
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

it("bounds what it says of goodbots.yaml as shown, with what hides written out", () => {
  const {
    lines: [said],
  } = settingsFaults([{ ...fault(undefined, 3), message: "\u202e".repeat(1000) }]);

  expect(said).toHaveLength(201);
});

it("says the rule a tool has without a line of its own", () => {
  expect([lineWords("allow", "ask"), lineWords(undefined, "ask")]).toEqual([
    "On its own",
    "Default: asks first",
  ]);
});

const asks = (rule: Tool["rule"], reading: Tool["rule"], install?: Tool["install"]) =>
  connectionRule("linear", {
    name: "linear__*",
    rule,
    reading,
    own: undefined,
    inherited: rule,
    install,
  }).asks;

const saidOfReading = (reading: string) =>
  `This is for the tools that change something. Those linear says only read ${reading}, unless one has a rule of its own.`;

it("says what a connection's tools that only read do, when its rule to ask leaves them out", () => {
  expect([
    asks("ask", "allow"),
    asks("ask-after-outside", "allow"),
    // No rule in goodbots.yaml can be read.
    asks("ask", "ask", "unreadable"),
    // `default: never`, and `linear__*: ask`.
    asks("ask", "never"),
    asks("allow", "allow"),
  ]).toEqual([
    saidOfReading("go on without asking"),
    saidOfReading("go on without asking"),
    undefined,
    saidOfReading("are not allowed"),
    undefined,
  ]);
});
