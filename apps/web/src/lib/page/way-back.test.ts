import { assert, it } from "vitest";
import { wayBack } from "./way-back.ts";

const at = (path: string) => `http://localhost${path}`;

/** How many pages back from the last of `paths`, or the page above. */
const from = (...paths: ReadonlyArray<string>) => {
  const way = wayBack(paths.map(at), paths.length - 1, "/above");

  return way.kind === "steps" ? way.steps : way.href;
};

it.each([
  ["the project its thread was opened from", ["/", "/projects/rio", "/threads/one"], 1],
  ["Needs you, from an approval's thread", ["/", "/needs-you", "/threads/one"], 1],
  ["past the tabs of the project you leave", ["/", "/projects/rio", "/projects/rio/memory"], 2],
  ["past the page that started the thread", ["/projects/rio", "/threads/new", "/threads/one"], 2],
  [
    "past an agent's form, once it is saved",
    ["/agents", "/agents/a", "/agents/a/edit", "/agents/a"],
    3,
  ],
  ["nowhere, from a notification", ["/threads/one"], "/above"],
  ["nowhere, when you only signed in before", ["/sign-in", "/threads/one"], "/above"],
])("Back goes to %s", (_, paths, expected) => {
  assert.strictEqual(from(...paths), expected);
});

it("Back never goes to a page that is ahead of you", () => {
  const addresses = ["/", "/threads/one", "/files"].map(at);

  assert.deepStrictEqual(wayBack(addresses, 1, "/above"), { kind: "steps", steps: 1 });
  assert.deepStrictEqual(wayBack(addresses, 0, "/above"), { kind: "above", href: "/above" });
});

it("Back climbs from a project's thread to Projects in a tab that opened on it, and never turns around", () => {
  let trail = ["/threads/one"];

  const seen = [...trail];

  for (const above of ["/projects/rio", "/projects"]) {
    const way = wayBack(trail.map(at), trail.length - 1, above);

    trail = way.kind === "steps" ? trail.slice(0, -way.steps) : [...trail.slice(0, -1), way.href];
    seen.push(...trail.slice(-1));
  }

  assert.deepStrictEqual(seen, ["/threads/one", "/projects/rio", "/projects"]);
});
