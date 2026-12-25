import { ThreadTools } from "@goodbots/core/thread-tools";
import { assert, it } from "vitest";
import { callsDone } from "./calls-done.ts";

it.each([...ThreadTools.allNames])("goodbots has words for its own %s once it ran", (name) => {
  assert.notMatch(callsDone([name]), /^Used /);
});

it.each([
  [["WebSearch", "WebFetch", "WebFetch"], "Searched the web, read 2 pages"],
  [["WebFetch", "WebSearch", "WebFetch"], "Read 2 pages, searched the web"],
  [["Remember", "Book", "Book"], "Remembered one thing, used tools 2 times"],
  [["linear__get_issue"], "Used Get issue · Linear"],
  [["price", "price"], "Used Price 2 times"],
  [["price", "linear__get_issue"], "Used tools 2 times"],
])("%s read as one line, each tool once", (names, line) => {
  assert.strictEqual(callsDone(names), line);
});
