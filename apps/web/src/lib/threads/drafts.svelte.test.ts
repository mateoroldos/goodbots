// @vitest-environment happy-dom
import { Schema } from "effect";
import { tick } from "svelte";
import { afterEach, assert, it, vi } from "vitest";
import { unsentReply } from "./drafts.svelte.ts";

const Reply = Schema.toStandardSchemaV1(
  Schema.Struct({
    threadId: Schema.String,
    messageId: Schema.String,
    text: Schema.String.check(Schema.isNonEmpty({ message: "Write a message." })),
  }),
);

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** What the page has once it loads: its scripts start over, and only the tab's storage stays. */
const load = async () => {
  vi.resetModules();

  const { unsentFirst, unsentReply } = await import("./drafts.svelte.ts");
  const { form, unsent } = unsentFirst();

  return {
    first: unsent,
    fields: form.fields,
    inRio: unsentFirst("prj_rio"),
    inLima: unsentFirst("prj_lima"),
    reply: unsentReply("thr_1"),
  };
};

/** Writes `words` on a visit to a thread, has them checked, and gives what the page says is wrong before you leave. */
const visit = async (words: string) => {
  const element = document.createElement("form");
  let said: ReadonlyArray<string> = [];
  let check: (() => Promise<void>) | undefined;

  const leave = $effect.root(() => {
    const { form } = unsentReply("thr_1");

    for (const [name, value] of [
      [form.fields.threadId.as("hidden", "thr_1").name, "thr_1"],
      [form.fields.messageId.as("hidden", "msg_1").name, "msg_1"],
      [form.fields.text.as("text").name, words],
    ] as const) {
      element.append(Object.assign(document.createElement("input"), { name, value }));
    }

    check = () => form.validate({ all: true, preflightOnly: true });

    $effect(() => {
      const [attachment] = Object.getOwnPropertySymbols(form);

      return attachment && form.preflight(Reply)[attachment]?.(element);
    });

    $effect(() => {
      said = (form.fields.text.issues() ?? []).map(({ message }) => message);
    });
  });

  await tick();
  await check?.();
  await tick();
  leave();

  return said;
};

it("a reply says what is wrong with it on each visit to its thread", async () => {
  assert.deepStrictEqual(await visit("Book it"), []);
  assert.deepStrictEqual(await visit(""), ["Write a message."]);
  assert.deepStrictEqual(await visit("Book it"), []);
});

it("what you are writing is there after a reload, with all it is sent with, until it is sent", async () => {
  const before = await load();
  before.fields.text.set("Book it");
  before.fields.agentId.set("randal");
  before.first.projectId = "prj_rio";
  before.first.files.all = [
    { key: "1", id: "fil_1", name: "roof.jpg", isPicture: true },
    { key: "2", id: undefined, name: "wall.jpg", isPicture: false },
  ];
  before.reply.form.fields.text.set("And a car");
  await tick();

  const after = await load();

  assert.deepStrictEqual(
    [after.fields.text.value(), after.fields.agentId.value()],
    ["Book it", "randal"],
  );
  assert.deepStrictEqual(
    [after.first.messageId, after.first.projectId],
    [before.first.messageId, "prj_rio"],
  );
  assert.deepStrictEqual(after.first.files.all, [
    { key: "fil_1", id: "fil_1", name: "roof.jpg", isPicture: true },
  ]);
  assert.strictEqual(after.reply.form.fields.text.value(), "And a car");
  assert.strictEqual(after.reply.unsent.messageId, before.reply.unsent.messageId);

  await after.first.send(async () => true);
  await after.reply.unsent.send(async () => true);
  await tick();

  assert.strictEqual(sessionStorage.length, 0);
});

it("what you write on a project's pages stays with that project", async () => {
  const before = await load();
  before.inRio.form.fields.text.set("Book it");
  before.inRio.unsent.files.all = [{ key: "1", id: "fil_1", name: "roof.jpg", isPicture: true }];
  await tick();

  const after = await load();

  assert.deepStrictEqual(
    [after.inRio.form.fields.text.value(), after.inRio.unsent.files.all.length],
    ["Book it", 1],
  );
  assert.deepStrictEqual(
    [after.inLima.unsent.isEmpty, after.first.isEmpty, before.inLima.unsent.isEmpty],
    [true, true, true],
  );
});

it.each([
  ["holds something else", () => sessionStorage.setItem("draft:first:", '{"text":"Book it"}')],
  ["is blocked", () => vi.stubGlobal("sessionStorage", undefined)],
])("a box still takes words when the tab's storage %s", async (_, spoil) => {
  spoil();

  const { fields } = await load();
  assert.strictEqual(fields.text.value(), undefined);

  fields.text.set("Book it");
  await tick();

  assert.strictEqual(fields.text.value(), "Book it");
});
