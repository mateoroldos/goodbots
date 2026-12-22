import { assert, it } from "@effect/vitest";
import { AgentId } from "@goodbots/domain/agent";
import { Requester } from "@goodbots/domain/approval";
import { MemoryId } from "@goodbots/domain/memory";
import { RuledBy } from "@goodbots/domain/rule";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { Schema } from "effect";
import type { Around } from "./call-view.ts";
import { callView } from "./call-view.ts";

const uuid = "019b0000-0000-7000-8000-000000000000";

const randal = Requester.cases.Agent.make({
  agentId: AgentId.make("randal"),
  threadId: ThreadId.fromUuid(uuid),
  turnId: TurnId.fromUuid(uuid),
});

const outside = Requester.cases.Outside.make({ client: "claude-code" });

const alone = { project: undefined, memory: undefined };

it.prop(
  "every param shows its name and value, however deep it is nested",
  [Schema.Array(Schema.Literals(["list", "object"]))],
  ([nesting]) => {
    const params = nesting.reduce<Schema.Json>(
      (inner, kind, depth) =>
        kind === "list"
          ? [`item${depth}`, inner]
          : { [`Key-${depth}`]: `beside${depth}`, inside: inner },
      { "Key-deep": "deepest" },
    );

    const shown = JSON.stringify(
      callView({ requester: outside, call: { name: "Book", params } }, alone),
    );

    const written = nesting.flatMap((kind, depth) =>
      kind === "list" ? [`item${depth}`] : [`Key-${depth}`, `beside${depth}`],
    );

    for (const text of [...written, "Key-deep", "deepest"]) {
      assert.include(shown, text);
    }
  },
);

it("a param goodbots' own words don't cover is listed", () => {
  const { words, rest } = callView(
    { requester: randal, call: { name: "WebSearch", params: { query: "flights", limit: 3 } } },
    alone,
  );

  assert.strictEqual(words, "flights");
  assert.deepStrictEqual(rest, [{ label: "Limit", value: { kind: "text", text: "3" } }]);
});

it("a forget shows the memory's words, or its id once they can't be read", () => {
  const id = MemoryId.fromUuid(uuid);
  const approval = { requester: randal, call: { name: "Forget", params: { id } } };

  assert.include(callView(approval, { ...alone, memory: { text: "Sofi flies at noon" } }), {
    words: "Sofi flies at noon",
  });
  assert.deepStrictEqual(callView(approval, alone).rest, [
    { label: "Id", value: { kind: "text", text: id } },
  ]);
});

it("an outside agent's tool never takes the words of goodbots' tool with the same name", () => {
  const { title, tool, rest } = callView(
    { requester: outside, call: { name: "SetProjectStatus", params: { status: "Booked" } } },
    alone,
  );

  assert.strictEqual(title, "Run");
  assert.strictEqual(tool, "SetProjectStatus");
  assert.deepStrictEqual(rest, [{ label: "Status", value: { kind: "text", text: "Booked" } }]);
});

it("what an approval allows beyond its call is on the card: a site for the thread, a memory's readers", () => {
  const link = {
    requester: randal,
    call: { name: "WebFetch", params: { url: "https://docs.example.org/a" } },
  };

  const ruledBy = RuledBy.cases.NewSite.make({ site: "docs.example.org" });

  assert.strictEqual(callView(link, alone).approve, "Read page");
  assert.strictEqual(
    callView({ ...link, ruledBy }, alone).approve,
    "Allow docs.example.org for this thread",
  );

  const readersOf = (params: Schema.JsonObject, around: Around) =>
    callView({ requester: randal, call: { name: "Remember", params } }, around).on;

  const inRio = { ...alone, project: { title: "Trip to Rio" } };

  assert.strictEqual(readersOf({ text: "Sofi flies" }, inRio), "For the threads in Trip to Rio");
  assert.strictEqual(readersOf({ text: "Sofi flies" }, alone), "For every thread");
  assert.strictEqual(readersOf({ text: "Sofi flies", scope: "global" }, inRio), "For every thread");
});

it("a blank value or name shows in quotes", () => {
  assert.deepStrictEqual(
    callView({ requester: outside, call: { name: "Bash", params: { " ": "  " } } }, alone).rest,
    [{ label: '" "', value: { kind: "text", text: '"  "' } }],
  );
});
