import { assert, it } from "@effect/vitest";
import { Gate } from "./gate.ts";

const origin = "https://goodbots.example";

it.each([
  ["GET", "/sign-in", true],
  ["POST", "/sign-in/link", true],
  ["POST", "/sign-in/passkey/start", true],
  ["POST", "/sign-in/passkey", true],
  ["GET", "/api/health", true],
  ["GET", "/", false],
  ["POST", "/sign-in", false],
  ["GET", "/sign-in/", false],
  ["GET", "/sign-in/__data.json", false],
  ["GET", "/sign%2Din", false],
  ["GET", "//sign-in", false],
  ["GET", "/threads/../sign-in", true],
  ["POST", "/sign-in/link?/remote=abc/startThread", false],
  ["GET", "/sign-in?/remote=abc/startThread", false],
  ["GET", "/_app/remote/abc/listThreads", false],
])("%s %s needs no device: %s", (method, path, expected) => {
  const request = new Request(`${origin}${path}`, {
    method,
    // What Kit would believe the path of a remote call to be.
    headers: { "x-sveltekit-pathname": "/sign-in" },
  });

  assert.strictEqual(Gate.isOpen(request), expected);
});

const fromPage = { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const asPage = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const asFrame = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" };

it.each<[string, string, Record<string, string>, boolean]>([
  ["a page's own post", "POST", { origin, "sec-fetch-site": "same-origin", ...fromPage }, false],
  ["a post that names no origin", "POST", {}, true],
  ["a post from a sandboxed page", "POST", { origin: "null" }, true],
  ["a post from another port", "POST", { origin: `${origin}:8443` }, true],
  ["a post from plain http", "POST", { origin: "http://goodbots.example" }, true],
  ["a delete from another site", "DELETE", { origin: "https://evil.example" }, true],
  ["an address you typed", "GET", { "sec-fetch-site": "none", ...asPage }, false],
  ["a link on another site", "GET", { "sec-fetch-site": "cross-site", ...asPage }, false],
  ["a read by another site", "GET", { "sec-fetch-site": "cross-site", ...fromPage }, true],
  ["a read by a sibling site", "GET", { "sec-fetch-site": "same-site", ...fromPage }, true],
  ["a frame on another site", "GET", { "sec-fetch-site": "cross-site", ...asFrame }, true],
  [
    "a form another site sends as a page",
    "POST",
    { origin: "https://evil.example", "sec-fetch-site": "cross-site", ...asPage },
    true,
  ],
])("%s is foreign: %s", (_, method, headers, expected) => {
  assert.strictEqual(Gate.isForeign(new Request(origin, { method, headers }), origin), expected);
});

it("takes 2 MB from who has no device, and stops reading a body that goes on", async () => {
  let given = 0;

  const endless = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      given += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });

  const whole = new Blob([new Uint8Array(Gate.maxBytes)]).stream();

  assert.strictEqual((await Gate.shortBody(whole))?.size, Gate.maxBytes);
  assert.strictEqual(await Gate.shortBody(endless), undefined);
  assert.isBelow(given, 5);
});
