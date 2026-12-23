import { expect, it } from "vitest";
import { toolGroups } from "#lib/agents/tool-groups.ts";

const tool = (
  name: string,
  rule: "allow" | "ask-after-outside" | "ask" = "allow",
  service?: string,
) => ({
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

it("says which part of a group asks only after outside text", () => {
  expect(
    said(
      tool("WebSearch", "ask-after-outside"),
      tool("WebFetch"),
      tool("Remember", "ask-after-outside"),
      tool("Forget", "ask-after-outside"),
      tool("SendEmail", "ask-after-outside"),
    ),
  ).toEqual([
    "Web: Search, read a page. On its own, asks for a new site, and after outside text to search",
    "Memory: Remember, forget. Asks after outside text",
    "SendEmail: . Asks after outside text",
  ]);

  expect(said(tool("Remember", "ask-after-outside"), tool("Forget"))).toEqual([
    "Memory: Remember, forget. On its own, asks to remember after outside text",
  ]);

  // The one that always asks doesn't read as if it waits for outside text.
  expect(said(tool("Remember", "ask"), tool("Forget", "ask-after-outside"))).toEqual([
    "Memory: Remember, forget. On its own, asks to remember, and after outside text to forget",
  ]);

  expect(said(tool("WebFetch", "ask-after-outside"))).toEqual([
    "Web: Read a page. Asks after outside text, and for a new site",
  ]);
});

it("shows a tool it has no words for by its name", () => {
  expect(said(tool("SendEmail", "ask", "Gmail"))).toEqual(["SendEmail: With Gmail. Asks first"]);
});
