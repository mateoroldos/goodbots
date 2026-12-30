import { assert, it } from "@effect/vitest";
import { Schema } from "effect";
import { ProjectStatus } from "./project.ts";

it.each([
  ["Flights booked for two of three.", true],
  ["Looking\nBecomes\nBooked", false],
  ["Looking Booked", false],
])("a status is one line, so it can't lay itself out as goodbots would: %j", (status, isOne) => {
  assert.strictEqual(Schema.is(ProjectStatus)(status), isOne);
});
