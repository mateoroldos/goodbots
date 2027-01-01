import { assert, it } from "@effect/vitest";
import { ThreadTools } from "@goodbots/core/thread-tools";
import { MemoryId } from "@goodbots/domain/memory";
import { RuledBy } from "@goodbots/domain/rule";
import { TaskId } from "@goodbots/domain/task";
import { ScheduleId, Weekly } from "@goodbots/domain/schedule";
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
  ["AddTasks", { titles: ["Book the flights"] }],
  ["ChangeTask", { id: TaskId.fromUuid(uuid), stage: "done" }],
  ["AddLink", { title: "Flights", url: "https://example.org/flights" }],
  ["Remember", { text: "Sofi flies at noon" }],
  ["Forget", { id: MemoryId.fromUuid(uuid) }],
  ["ChangeInstructions", { replace: "", with: "Be brief.", because: "be brief" }],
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

const dawn = {
  days: ["monday"],
  times: ["07:00", "09:00", "11:00", "13:00", "15:00"],
} as const;

const inTokyo = DateTime.zoneMakeNamedUnsafe("Asia/Tokyo");

/** How a call that adds a schedule says when, and what it lists beside. */
const addedAt = (when: Schema.Json, zone?: string) => {
  const { on, schedule, rest } = callView(
    {
      isOutside: false,
      call: {
        name: "AddSchedule",
        params: { title: "Trip", ask: "Check it.", when, ...(zone && { zone }) },
      },
    },
    alone,
  );

  return [schedule, on, rest.length];
};

it("a new schedule names every time it runs at, and whose clocks they go by", () => {
  assert.deepStrictEqual(addedAt(dawn), [
    "Trip",
    "Every Monday at 07:00, 09:00, 11:00, 13:00 and 15:00, in your time zone",
    0,
  ]);
  assert.deepStrictEqual(addedAt({ days: ["monday"], times: ["07:00"] }, "Asia/Tokyo"), [
    "Trip",
    "Every Monday at 07:00, Asia/Tokyo time",
    0,
  ]);
  // A wait goes by no clock, so the zone stays a param of its own.
  assert.deepStrictEqual(addedAt({ everyMinutes: 60 }, "Asia/Tokyo"), [
    "Trip",
    "Every hour, 24 runs a day",
    1,
  ]);
});

/** What a call says about the task "Book the flights". */
const onTask = (name: string, given: Record<string, Schema.Json>, isWaiting = true) => {
  const { title, words, was, rest } = callView(
    { isOutside: false, call: { name, params: { id: TaskId.fromUuid(uuid), ...given } } },
    { ...alone, task: { title: "Book the flights" }, isWaiting },
  );

  return [title, words, was?.words, rest];
};

it("a call on a task says which one, and what a new title replaces only while it waits", () => {
  const renamed = { title: "Book all three", stage: "doing" };
  const renames = "Rename a task and move it to Doing";

  assert.deepStrictEqual(onTask("ChangeTask", renamed), [
    renames,
    "Book all three",
    "Book the flights",
    [],
  ]);
  assert.deepStrictEqual(onTask("ChangeTask", renamed, false), [
    renames,
    "Book all three",
    undefined,
    [],
  ]);
  assert.deepStrictEqual(onTask("ChangeTask", { stage: "done" }), [
    "Move a task to Done",
    "Book the flights",
    undefined,
    [],
  ]);
  assert.deepStrictEqual(onTask("RemoveTask", {}), [
    "Remove a task",
    "Book the flights",
    undefined,
    [],
  ]);
});

/** What a call says while the status is "Looking", and a schedule in Tokyo, but for `now`, runs at the times of `dawn`. */
const overOld = (
  name: string,
  params: Schema.JsonObject,
  { isWaiting = true, ...now }: { isWaiting?: boolean } & Partial<Around["schedule"]> = {},
) => {
  const { title, schedule, on, words, was, rest } = callView(
    { isOutside: false, call: { name, params } },
    {
      project: { title: "Rio", status: "Looking" },
      memory: undefined,
      schedule: { title: "Trip", ask: "Check it.", when: Weekly.make(dawn), zone: inTokyo, ...now },
      isWaiting,
    },
  );

  assert.deepStrictEqual(rest, []);

  return { title, schedule, on, words, was };
};

const changed = (params: Record<string, Schema.Json>, now?: Partial<Around["schedule"]>) =>
  overOld("ChangeSchedule", { id: ScheduleId.fromUuid(uuid), ...params }, now);

const atDawn = "Every Monday at 07:00, 09:00, 11:00, 13:00 and 15:00, Asia/Tokyo time";

it("a new status or schedule says what it replaces, and nothing when that is the same, or once it ran", () => {
  assert.strictEqual(overOld("SetProjectStatus", { status: "Booked" }).was?.words, "Looking");
  assert.isUndefined(overOld("SetProjectStatus", { status: "Looking" }).was?.words);
  assert.isUndefined(
    overOld("SetProjectStatus", { status: "Booked" }, { isWaiting: false }).was?.words,
  );

  assert.deepStrictEqual(changed({ ask: "Check both.", when: dawn, zone: "Asia/Tokyo" }), {
    title: "Change a schedule",
    schedule: "Trip",
    on: atDawn,
    words: "Check both.",
    was: { on: undefined, words: "Check it." },
  });
});

it("a schedule given only other times says both by the zone it has now, as another call can change that first", () => {
  const { on, was } = changed({
    when: { ...dawn, times: ["07:00", "10:00", "11:00", "13:00", "15:00"] },
  });

  assert.deepStrictEqual(
    [on, was?.on],
    [
      "Every Monday at 07:00, 10:00, 11:00, 13:00 and 15:00, in its own time zone, now Asia/Tokyo",
      "Every Monday at 07:00, 09:00, 11:00, 13:00 and 15:00, in its own time zone, now Asia/Tokyo",
    ],
  );
});

it("a schedule given the times it has replaces none", () => {
  assert.isUndefined(changed({ when: dawn }).was?.on);
});

it("a schedule given only another zone names no time, as another call can change those first", () => {
  const { on, was } = changed({ zone: "Europe/Madrid" });

  assert.deepStrictEqual([on, was?.on], ["Runs on Europe/Madrid time", "Runs on Asia/Tokyo time"]);
  assert.isUndefined(changed({ zone: "Asia/Tokyo" }).was?.on);
});

it("a schedule that went by no clock says whose clocks its new times go by", () => {
  const { on, was } = changed(
    { when: { days: ["friday"], times: ["09:00"] } },
    { when: { everyMinutes: 60 } },
  );

  assert.deepStrictEqual(
    [on, was?.on],
    ["Every Friday at 09:00, in its own time zone, now Asia/Tokyo", "Every hour, 24 runs a day"],
  );
});

it("a schedule's new name says that it is one", () => {
  const { rest } = callView(
    {
      isOutside: false,
      call: { name: "ChangeSchedule", params: { id: ScheduleId.fromUuid(uuid), title: "Flights" } },
    },
    alone,
  );

  assert.deepInclude(rest, { label: "New name", value: { kind: "text", text: "Flights" } });
});

const ending = (around: Parameters<typeof overOld>[2]) =>
  overOld("EndSchedule", { id: ScheduleId.fromUuid(uuid) }, around);

it("ending a schedule says when it runs and what it asks, while the call waits", () => {
  assert.include(ending({}), { schedule: "Trip", on: atDawn, words: "Check it." });
  assert.include(ending({ isWaiting: false }), {
    title: "End a schedule",
    schedule: "Trip",
    on: undefined,
    words: undefined,
  });
});

it("a call on a schedule that ended says so, and that it replaces nothing", () => {
  const now = { endedAt: DateTime.makeUnsafe("2026-06-01T07:00:00Z") };

  assert.include(ending(now), { title: "End a schedule that ended already", on: undefined });
  // It ended as you approved it.
  assert.strictEqual(ending({ ...now, isWaiting: false }).title, "End a schedule");
  assert.deepStrictEqual(changed({ ask: "Check both." }, now), {
    title: "Change a schedule that ended",
    schedule: "Trip",
    on: undefined,
    words: "Check both.",
    was: { on: undefined, words: undefined },
  });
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

it("a link to a look-alike site names it as a browser reads it", () => {
  // The first letter is Cyrillic.
  const params = { title: "Our place", url: "https://аirbnb.com/rooms/1" };

  assert.strictEqual(
    callView({ isOutside: false, call: { name: "AddLink", params } }, alone).title,
    "Add a link to xn--irbnb-3ve.com",
  );
});

/** What the button that approves says, for a tool of the connection at `address`. */
const verbOf = (name: string, isOutside: boolean, address?: string) =>
  callView({ isOutside, call: { name, params: {} } }, { ...alone, address }).approve;

it("a tool says Save draft only as your agent's, over a connection that leads to Gmail", () => {
  const gmail = "https://gmailmcp.googleapis.com/mcp/v1";

  assert.strictEqual(verbOf("mail__create_draft", false, gmail), "Save draft");
  assert.strictEqual(verbOf("gmail__create_draft", false, "https://gmail.example/mcp"), "Run");
  assert.strictEqual(verbOf("gmail__create_draft", false), "Run");
  assert.strictEqual(verbOf("gmail__create_draft", true, gmail), "Run");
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

  const inRio = { ...alone, project: { title: "Trip to Rio", status: "Looking" } };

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
