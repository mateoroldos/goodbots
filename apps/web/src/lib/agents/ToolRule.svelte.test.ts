// @vitest-environment happy-dom
import type { Rule, RuleChange } from "@goodbots/domain/rule";
import { mount, settled, unmount } from "svelte";
import { afterEach, assert, beforeEach, it } from "vitest";
import ToolRule from "./ToolRule.svelte";

/** The saves asked for, each until it is answered. */
let asked: Array<{ readonly change: RuleChange; readonly answer: (error?: Error) => void }> = [];

const forget = (own: Rule | undefined) => ({
  name: "Forget",
  does: "Forget",
  rule: own ?? ("allow" as const),
  isFixed: false,
  own,
  inherited: "allow" as const,
});

const props = $state({
  tool: forget(undefined),
  onchange: (change: RuleChange) =>
    new Promise<void>((resolve, reject) => {
      asked.push({
        change,
        answer: (error) => {
          if (error !== undefined) {
            reject(error);

            return;
          }

          // The page reads the file again with the answer.
          props.tool = forget(change.to);
          resolve();
        },
      });
    }),
});

let row: Record<string, never>;

const menu = () => document.querySelector("select");

/** The option a select holds. happy-dom keeps `selectedOptions` as it was first read. */
const held = (select: HTMLSelectElement) => select.options[select.selectedIndex];

const shown = () => {
  const select = menu();

  return select ? held(select)?.textContent : undefined;
};

const undo = () => document.querySelector<HTMLButtonElement>("button[aria-label^=Undo]");
const status = () => document.querySelector("[role=status]")?.textContent;

const choose = async (value: Rule | "none") => {
  const select = menu();

  if (select) {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  await settled();
};

/** Answers the save asked for last. */
const answer = async (error?: Error) => {
  asked.at(-1)?.answer(error);

  await new Promise((resolve) => {
    setTimeout(resolve);
  });

  await settled();
};

beforeEach(async () => {
  asked = [];
  props.tool = forget(undefined);
  row = mount(ToolRule, { target: document.body, props });
  await settled();

  // happy-dom matches no option with `:checked`, which is how Svelte reads what a select holds.
  const select = menu();
  const find = select?.querySelector.bind(select);

  if (select && find) {
    select.querySelector = (query: string) =>
      query === ":checked" ? (held(select) ?? null) : find(query);
  }
});

afterEach(() => unmount(row));

it("saves the rule you choose, and Undo takes it back", async () => {
  await choose("ask");
  await answer();

  assert.deepStrictEqual([shown(), status()], ["Asks first", "Saved"]);

  undo()?.click();
  await answer();

  assert.deepStrictEqual(
    asked.map(({ change }) => change),
    [
      { tool: "Forget", from: undefined, to: "ask" },
      { tool: "Forget", from: "ask", to: undefined },
    ],
  );
  assert.deepStrictEqual(
    [shown(), status(), undo(), document.activeElement],
    ["Default: on its own", "Undone", null, menu()],
  );
});

it("saves a second choice made while the first is saving, after it", async () => {
  await choose("ask");
  await choose("never");

  assert.strictEqual(asked.length, 1);

  await answer();

  assert.deepStrictEqual(asked.at(-1)?.change, { tool: "Forget", from: "ask", to: "never" });

  await answer();

  assert.deepStrictEqual([shown(), props.tool.own], ["Never", "never"]);
});

it("shows what the file has, and why, when a save is refused, whatever you chose since", async () => {
  await choose("ask");
  await choose("never");
  await answer(new TypeError("Failed to fetch"));

  assert.deepStrictEqual([shown(), undo(), asked.length], ["Default: on its own", null, 1]);
  assert.include(document.querySelector("[role=alert]")?.textContent, "Couldn't reach goodbots");

  await choose("allow");
  await answer();

  assert.deepStrictEqual([shown(), document.querySelector("[role=alert]")], ["On its own", null]);
});

it("offers no Undo once the file says something else than you chose", async () => {
  await choose("ask");
  await answer();

  props.tool = forget("never");
  await settled();

  assert.deepStrictEqual([shown(), undo(), status()], ["Never", null, ""]);
});
