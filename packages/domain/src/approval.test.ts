import { assert, it } from "@effect/vitest";
import { DateTime, Option, Schema } from "effect";
import { Approval, ApprovalId, ApprovalStatus, Requester } from "./approval.ts";

it.prop(
  "an approval holds when it was decided exactly when it was",
  [ApprovalStatus, Schema.Struct({ decidedAt: Schema.optionalKey(Schema.DateTimeUtc) })],
  ([status, decided]) => {
    const at = DateTime.makeUnsafe("2026-12-11T12:00:00Z");

    const made = Approval.makeOption({
      id: ApprovalId.fromUuid("019b0000-0000-7000-8000-000000000001"),
      requester: Requester.cases.Outside.make({ client: "claude-code" }),
      call: { name: "Bash", params: {} },
      status,
      createdAt: at,
      ...decided,
    });

    assert.strictEqual(
      Option.isSome(made),
      (decided.decidedAt !== undefined) === (status !== "pending"),
    );
  },
);
