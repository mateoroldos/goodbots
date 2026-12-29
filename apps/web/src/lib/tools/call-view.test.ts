import { assert, it } from "@effect/vitest";
import { ThreadTools } from "@goodbots/core/thread-tools";
import { MemoryId } from "@goodbots/domain/memory";
import { RuledBy } from "@goodbots/domain/rule";
import { ScheduleId } from "@goodbots/domain/schedule";
import { DateTime, Schema } from "effect";
import type { Around } from "./call-view.ts";
import { callView } from "./call-view.ts";
import type { Shown } from "./params.ts";

const uuid = "019b0000-0000-7000-8000-000000000000";

const alone = { project: undefined, memory: undefined, schedule: undefined };

const readersOf = (params: Schema.JsonObject, around: Around) =>
  callView({ isOutside: false, call: { name: "Remember", params } }, around).on;

const text = (value: string): Shown => ({ kind: "text", text: value });

/** A call of each tool a thread can have. */
const calls = new Map<string, Schema.JsonObject>([
  ["ReadResult", { result: "res_1" }],
  ["SetProjectStatus", { status: "Booked" }],
  ["Remember", { text: "Sofi flies at noon" }],
  ["Forget", { id: MemoryId.fromUuid(uuid) }],
  [
    "AddSchedule",
    { title: "Trip", ask: "Check it.", when: { days: ["monday"], times: ["07:00"] } },
  ],
  ["ChangeSchedule", { id: ScheduleId.fromUuid(uuid), ask: "Check it." }],
  ["EndSchedule", { id: ScheduleId.fromUuid(uuid) }],
  ["WebSearch", { query: "flights" }],
  ["WebFetch", { url: "https://docs.example.org/a" }],
]);

it.each([...ThreadTools.allNames])("goodbots has words for its own %s", (name) => {
  const { title, others } = callView(
    { isOutside: false, call: { name, params: calls.get(name) ?? {} } },
    alone,
  );

  assert.isUndefined(others);
  assert.notStrictEqual(title, "Run");
});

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
      callView({ isOutside: true, call: { name: "Book", params } }, alone),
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
    { isOutside: false, call: { name: "WebSearch", params: { query: "flights", limit: 3 } } },
    alone,
  );

  assert.strictEqual(words, "flights");
  assert.deepStrictEqual(rest, [{ label: "Limit", value: { kind: "text", text: "3" } }]);
});

const dawn = { days: ["monday"], times: ["07:00", "09:00", "11:00", "13:00", "15:00"] };

/** How a call that adds a schedule says when, and what it lists beside. */
const addedAt = (when: Schema.Json, zone?: string) => {
  const { on, rest } = callView(
    {
      isOutside: false,
      call: {
        name: "AddSchedule",
        params: { title: "Trip", ask: "Check it.", when, ...(zone && { zone }) },
      },
    },
    { ...alone, zone: "Europe/Madrid" },
  );

  return [on, rest.length];
};

it("a new schedule names every time it runs at, and the zone when one was given", () => {
  assert.deepStrictEqual(addedAt(dawn), [
    "Trip. Every Monday at 07:00, 09:00, 11:00, 13:00 and 15:00",
    0,
  ]);
  assert.deepStrictEqual(addedAt({ days: ["monday"], times: ["07:00"] }, "Asia/Tokyo"), [
    "Trip. Every Monday at 07:00, Asia/Tokyo time",
    0,
  ]);
  // A wait goes by no clock, so the zone stays a param of its own.
  assert.deepStrictEqual(addedAt({ everyMinutes: 60 }, "Asia/Tokyo"), [
    "Trip. Every hour, 24 runs a day",
    1,
  ]);
});

/** How a call that changes when a schedule in `zone` runs says so. */
const changedIn = (zone: string) =>
  callView(
    {
      isOutside: false,
      call: {
        name: "ChangeSchedule",
        params: { id: ScheduleId.fromUuid(uuid), when: { days: ["monday"], times: ["07:00"] } },
      },
    },
    {
      ...alone,
      schedule: { title: "Trip", zone: DateTime.zoneMakeNamedUnsafe(zone) },
      zone: "Europe/Madrid",
    },
  ).on;

it("a changed schedule names its own zone where yours is another", () => {
  assert.strictEqual(changedIn("Asia/Tokyo"), "Trip. Every Monday at 07:00, Asia/Tokyo time");
  assert.strictEqual(changedIn("Europe/Madrid"), "Trip. Every Monday at 07:00");
});

it("a forget shows the memory's words, or its id once they can't be read", () => {
  const id = MemoryId.fromUuid(uuid);
  const approval = { isOutside: false, call: { name: "Forget", params: { id } } };

  assert.include(callView(approval, { ...alone, memory: { text: "Sofi flies at noon" } }), {
    words: "Sofi flies at noon",
  });
  assert.deepStrictEqual(callView(approval, alone).rest, [
    { label: "Id", value: { kind: "text", text: id } },
  ]);
});

it("an outside agent's tool never takes the words of goodbots' tool with the same name", () => {
  const { title, others, rest } = callView(
    { isOutside: true, call: { name: "SetProjectStatus", params: { status: "Booked" } } },
    alone,
  );

  assert.strictEqual(title, "Run");
  assert.deepStrictEqual(others, { name: "SetProjectStatus", inTitle: false });
  assert.deepStrictEqual(rest, [{ label: "Status", value: { kind: "text", text: "Booked" } }]);
});

/** What the button that approves says, for a tool of the connection at `address`. */
const verbOf = (
  name: string,
  isOutside: boolean,
  address?: string,
  params: Schema.JsonObject = {},
) => callView({ isOutside, call: { name, params } }, { ...alone, address }).approve;

it("a tool says Send only as your agent's, over a connection that leads to Gmail", () => {
  const gmail = "https://gmailmcp.googleapis.com/mcp/v1";

  assert.strictEqual(verbOf("mail__send_message", false, gmail), "Send");
  assert.strictEqual(verbOf("gmail__send_message", false, "https://gmail.example/mcp"), "Run");
  assert.strictEqual(verbOf("gmail__send_message", false), "Run");
  assert.strictEqual(verbOf("gmail__send_message", true, gmail), "Run");
  // It would send a mail that only its id tells of.
  assert.strictEqual(verbOf("mail__send_message", false, gmail, { draftId: "r-1" }), "Run");
});

it("the 10th change of a turn asks whether to go on, whatever its tool", () => {
  const asked = { isOutside: false, ruledBy: RuledBy.cases.ManyCalls.make({ count: 10 }) };

  for (const name of ["send-mail", "SetProjectStatus"]) {
    const { approve, decline } = callView(
      { ...asked, call: { name, params: { status: "a" } } },
      alone,
    );

    assert.deepStrictEqual([approve, decline], ["Keep going", "Stop here"]);
  }
});

it("what an approval allows beyond its call is on the card: a site for the thread, a memory's readers", () => {
  const link = {
    isOutside: false,
    call: { name: "WebFetch", params: { url: "https://docs.example.org/a" } },
  };

  const ruledBy = RuledBy.cases.NewSite.make({ site: "docs.example.org" });

  assert.strictEqual(callView(link, alone).approve, "Read page");
  assert.strictEqual(
    callView({ ...link, ruledBy }, alone).approve,
    "Allow docs.example.org for this thread",
  );

  const inRio = { ...alone, project: { title: "Trip to Rio" } };

  assert.strictEqual(readersOf({ text: "Sofi flies" }, inRio), "For the threads in Trip to Rio");
  assert.strictEqual(readersOf({ text: "Sofi flies" }, alone), "For every thread");
  assert.strictEqual(readersOf({ text: "Sofi flies", scope: "global" }, inRio), "For every thread");
});

it("a value or name that would read as another shows as it is written", () => {
  assert.deepStrictEqual(
    callView(
      {
        isOutside: true,
        call: {
          name: "Bash",
          params: { " ": "  ", on: true, off: "true", filePath: "a", file_path: "b" },
        },
      },
      alone,
    ).rest,
    [
      { label: '" "', value: text('"  "') },
      { label: "On", value: text("true") },
      { label: "Off", value: text('"true"') },
      { label: "filePath", value: text("a") },
      { label: "file_path", value: text("b") },
    ],
  );
});

it("a tool of yours never reads as goodbots' own words", () => {
  const call = { name: "search-the-web", params: {} };

  assert.strictEqual(
    callView({ isOutside: false, call }, alone).title,
    "Search the web · your tool",
  );
});
