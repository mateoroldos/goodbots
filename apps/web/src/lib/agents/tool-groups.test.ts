import { expect, it } from "vitest";
import { toolGroups } from "#lib/agents/tool-groups.ts";

const tool = (name: string, rule: "allow" | "ask" = "allow", service?: string) => ({
  name,
  rule,
  service,
});

const said = (...tools: Parameters<typeof toolGroups>[0]) =>
  toolGroups(tools).map(({ title, does, rule }) => `${title}: ${does}. ${rule}`);

it("says what an agent can use by what it touches, and what it asks before", () => {
  expect(
    said(
      tool("SetProjectStatus", "ask"),
      tool("Remember"),
      tool("Forget"),
      tool("WebSearch", "allow", "Exa"),
      tool("WebFetch"),
    ),
  ).toEqual([
    "Web: Search with Exa, read a page. On its own, asks for a new site",
    "Memory: Remember, forget. On its own",
    "Projects: Set the status. Asks first",
  ]);
});

it("names the part of a group that asks, and never says a page is read on its own when it asks", () => {
  expect(said(tool("Remember"), tool("Forget", "ask"), tool("WebFetch", "ask"))).toEqual([
    "Web: Read a page. Asks first",
    "Memory: Remember, forget. On its own, asks to forget",
  ]);

  expect(said(tool("WebSearch", "ask"), tool("WebFetch"))).toEqual([
    "Web: Search, read a page. On its own, asks to search and for a new site",
  ]);
});

it("shows a tool it has no words for by its name", () => {
  expect(said(tool("SendEmail", "ask", "Gmail"))).toEqual(["SendEmail: With Gmail. Asks first"]);
});
