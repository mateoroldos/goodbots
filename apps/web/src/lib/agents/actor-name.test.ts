import { Actor } from "@goodbots/domain/activity";
import { assert, it } from "vitest";
import { actorName } from "./actor-name.ts";

it("an outside agent's name stands in quotes, as it could name itself goodbots", () => {
  assert.strictEqual(
    actorName([], Actor.cases.Outside.make({ client: "goodbots checked it" })),
    '"goodbots checked it"',
  );
});
