// @vitest-environment happy-dom
import { assert, it } from "vitest";
import { isNewThreadKey, newThreadHref } from "./new-thread.ts";

const threads = [
  { id: "thr_rio", projectId: "prj_rio" },
  { id: "thr_alone", projectId: undefined },
];

it.each([
  ["a project's page", "/projects/prj_rio", { projectId: "prj_rio" }, "?projectId=prj_rio"],
  ["a project's memories", "/memory/prj_rio", { place: "prj_rio" }, "?projectId=prj_rio"],
  ["the memories of every thread", "/memory/everywhere", { place: "everywhere" }, ""],
  ["a project's thread", "/threads/thr_rio", { threadId: "thr_rio" }, "?projectId=prj_rio"],
  ["a new thread's page in a project", "/threads/new?projectId=prj_rio", {}, "?projectId=prj_rio"],
  ["a thread in no project", "/threads/thr_alone", { threadId: "thr_alone" }, ""],
  ["Home", "/", {}, ""],
])(
  "from %s, a new thread starts in the project you see there, if any",
  (_, path, params, query) => {
    assert.strictEqual(
      newThreadHref({ params, url: new URL(path, "http://localhost") }, threads),
      `/threads/new${query}`,
    );
  },
);

const press = () => isNewThreadKey(new KeyboardEvent("keydown", { key: "c" }));

it.each([
  ["while you type", "<textarea></textarea>"],
  ["while a list has the focus", "<select></select>"],
  ["under a sheet", '<div role="dialog"></div>'],
])("C starts no thread %s", (_, open) => {
  assert.isTrue(press());

  document.body.innerHTML = open;
  document.querySelector<HTMLElement>("textarea, select")?.focus();

  assert.isFalse(press());

  document.body.replaceChildren();
});

it("a press of C starts a new thread, and a held C starts no more", () => {
  assert.isTrue(press());
  assert.isFalse(isNewThreadKey(new KeyboardEvent("keydown", { key: "c", repeat: true })));
});
