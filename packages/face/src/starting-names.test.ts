import { expect, it } from "vitest";
import { startingName } from "./starting-names.ts";

/** Every name it gives, one agent after another, until it has none left. */
const givenOut = () => {
  const agents: Array<{ id: string; name: string }> = [];

  for (let name = startingName(agents); name !== ""; name = startingName(agents)) {
    agents.push({ id: name.toLowerCase(), name });
  }

  return agents;
};

it("starts each agent with a name none has, as its name or its file's, and with nothing once all are taken", () => {
  const all = givenOut();
  const [last, ...others] = all;

  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  expect(startingName(others)).toBe(last?.name);
  expect(startingName([...others, { id: last?.id ?? "", name: "Renamed" }])).toBe("");
});
