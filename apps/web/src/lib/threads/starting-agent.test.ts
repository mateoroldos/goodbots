import { assert, it } from "vitest";
import { startingAgent } from "./starting-agent.ts";

const agents = [{ id: "alan" }, { id: "mila" }, { id: "randal" }];
const threads = [{ agentId: "gone" }, { agentId: "randal" }, { agentId: "mila" }];

it.each([
  { is: "the one you are writing to", writingTo: "mila", threads, starts: "mila" },
  {
    is: "the one whose page you are on, though you were writing to another",
    writingTo: "mila",
    pageOf: "alan",
    threads,
    starts: "alan",
  },
  {
    is: "the one whose page you are on",
    writingTo: undefined,
    pageOf: "alan",
    threads,
    starts: "alan",
  },
  { is: "your newest thread's", writingTo: undefined, threads, starts: "randal" },
  {
    is: "the one you are writing to, though its file broke, so your words go to no other",
    writingTo: "broken",
    threads,
    starts: "broken",
  },
  { is: "the first, before any thread", writingTo: undefined, threads: [], starts: "alan" },
])("a new thread's agent is $is", ({ starts, ...candidates }) => {
  assert.strictEqual(startingAgent({ agents, ...candidates }), starts);
});
