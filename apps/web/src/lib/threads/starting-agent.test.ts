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
    is: "your newest thread's, when the one you wrote to is gone",
    writingTo: "gone",
    threads,
    starts: "randal",
  },
  { is: "the first, before any thread", writingTo: undefined, threads: [], starts: "alan" },
])("a new thread's agent is $is", ({ starts, ...candidates }) => {
  assert.strictEqual(startingAgent({ agents, ...candidates }), starts);
});
