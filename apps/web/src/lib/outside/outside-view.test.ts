import { Origin } from "@goodbots/domain/origin";
import type { Origins } from "@goodbots/domain/origin";
import { WebUrl } from "@goodbots/domain/web";
import { expect, it } from "vitest";
import { memoryOutside, statusOutside } from "./outside-view.ts";

const page = (url: string) => Origin.cases.Page.make({ url: WebUrl.make(url) });

const tool = (name: string) => Origin.cases.Tool.make({ name });

const client = Origin.cases.Client.make({ client: "claude-code" });

it.each<[Origins, string, string]>([
  [[page("https://travel.example/sofi")], "travel.example", "travel.example"],
  // Two pages of one site are one place.
  [[page("https://a.example/1"), page("https://a.example/2")], "a.example", "a.example"],
  [
    [page("https://a.example/"), tool("notes__find_note")],
    "a.example and 1 more",
    "a.example and Notes",
  ],
  [
    [tool("WebSearch"), page("https://a.example/"), tool("WebFetch"), client],
    "Web search and 3 more",
    "a web search, a.example and 2 more",
  ],
  [
    [tool("WebFetch"), tool("check-flights")],
    "Page that didn’t load and 1 more",
    "a page that didn’t load and your tool Check flights",
  ],
])("names where a memory's outside text came from: %o", (origins, label, read) => {
  const view = memoryOutside("Randal", origins);

  expect(view.label).toBe(label);
  expect(
    view.why.startsWith(`Randal saved this after reading text from ${read}. If it’s true`),
  ).toBe(true);
});

it("never says that an outside agent set a status, only that it may come from one", () => {
  const { label, why } = statusOutside([client]);

  expect(label).toBe("Outside goodbots");
  expect(why).toContain("This may come from claude-code, outside goodbots.");
});

it("names every origin of a status that an agent set after reading a page and an outside agent's text", () => {
  expect(statusOutside([page("https://a.example/"), client]).why).toContain(
    "An agent set this after reading text from a.example and claude-code.",
  );
});
