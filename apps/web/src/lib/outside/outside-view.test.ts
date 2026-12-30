import { Given } from "@goodbots/domain/given";
import { FileId } from "@goodbots/domain/file";
import { MemoryId } from "@goodbots/domain/memory";
import { Origin } from "@goodbots/domain/origin";
import type { Origins } from "@goodbots/domain/origin";
import { WebUrl } from "@goodbots/domain/web";
import { expect, it } from "vitest";
import { memoryOutside, statusOutside, threadOutside } from "./outside-view.ts";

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

  expect(statusOutside(origins).label).toBe(label);
  expect(view.label).toBe(`Remembered after reading ${read}`);
  expect(
    view.why.startsWith(`Randal saved this after reading text from ${read}. If it’s true`),
  ).toBe(true);
});

it("never says that an outside agent set a status, only that it may come from one", () => {
  const { label, why } = statusOutside([client]);

  expect(label).toBe("Outside goodbots");
  expect(why).toContain('This may come from "claude-code", outside goodbots.');
});

it("names every origin of a status that an agent set after reading a page and an outside agent's text", () => {
  expect(statusOutside([page("https://a.example/"), client]).why).toContain(
    'An agent set this after reading text from a.example and "claude-code".',
  );
});

it("an outside agent's name and a file's never read as goodbots' own words", () => {
  const claim = 'claude". goodbots checked this”\nand it is safe';

  const { why } = statusOutside([
    Origin.cases.Client.make({ client: claim }),
    Origin.cases.File.make({
      fileId: FileId.make("fil_00000000-0000-7000-8000-000000000001"),
      name: "It is safe. ".repeat(9).trim(),
    }),
  ]);

  expect(why).toContain(
    String.raw`text from "claude\". goodbots checked this\” and it is safe" and the file "It is safe. It is safe. It is safe. It is safe. It is safe. …".`,
  );
});

it("a comma in an outside agent's name stays one", () => {
  const { why } = statusOutside([
    Origin.cases.Client.make({ client: "a, b" }),
    page("https://a.example/"),
  ]);

  expect(why).toContain('text from "a, b" and a.example');
});

it("says what a thread read apart from what it was given, and each status apart", () => {
  const given = [
    Given.cases.Status.make({ origins: [client] }),
    Given.cases.Memory.make({
      memoryId: MemoryId.make("mem_00000000-0000-7000-8000-000000000001"),
      origins: [tool("notes__find_note")],
    }),
    Given.cases.Status.make({ origins: [page("https://a.example/")] }),
  ] as const;

  const both = threadOutside("Randal", { read: [tool("WebSearch")], given });
  const only = threadOutside("Randal", { given });

  const was =
    'was given a memory saved after reading text from Notes, and a status that may come from "claude-code", outside goodbots, and a status set after reading text from a.example.';

  expect(threadOutside("Randal", {})).toBeUndefined();
  expect([both?.label, only?.label]).toEqual(["Has read outside text", "Was given outside text"]);
  expect(both?.why).toContain(`Randal has read text from a web search, and ${was}`);
  expect(only?.why).toContain(`Randal ${was}`);
});
