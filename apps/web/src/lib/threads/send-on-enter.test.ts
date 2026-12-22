// @vitest-environment happy-dom
import { afterEach, assert, it, vi } from "vitest";
import { sendOnEnter } from "./send-on-enter.ts";

afterEach(() => void vi.unstubAllGlobals());

/** Whether `init`'s key submits a box's form, and whether it breaks the line. */
const press = (init: KeyboardEventInit, canSend = true) => {
  const form = document.createElement("form");
  let sends = false;

  document.body.append(form);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    sends = true;
  });

  const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true, ...init });

  sendOnEnter(event, { form, canSend });

  return { sends, breaks: !event.defaultPrevented };
};

it.each([
  ["Enter sends", {}, true, { sends: true, breaks: false }],
  ["Shift and Enter break the line", { shiftKey: true }, true, { sends: false, breaks: true }],
  ["Enter ends a composed word", { isComposing: true }, true, { sends: false, breaks: true }],
  ["Enter ends one in Safari", { keyCode: 229 }, true, { sends: false, breaks: true }],
  ["a held Enter does nothing", { repeat: true }, true, { sends: false, breaks: false }],
  ["Enter with nothing to send does nothing", {}, false, { sends: false, breaks: false }],
])("%s", (_, init, canSend, expected) => {
  assert.deepStrictEqual(press(init, canSend), expected);
});

it("Enter breaks the line on a touch keyboard", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));

  assert.deepStrictEqual(press({}), { sends: false, breaks: true });
});
