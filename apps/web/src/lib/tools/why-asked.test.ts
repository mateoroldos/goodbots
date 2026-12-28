import type { AllGiven } from "@goodbots/domain/given";
import { Given } from "@goodbots/domain/given";
import { MemoryId } from "@goodbots/domain/memory";
import { Origin } from "@goodbots/domain/origin";
import { RuledBy } from "@goodbots/domain/rule";
import { expect, it } from "vitest";
import { whyAsked, whyUnasked } from "#lib/tools/why-asked.ts";

/** What the thread had read. */
const read = [Origin.cases.Tool.make({ name: "WebSearch" })] as const;

const { AgentFile, Default, InstallFile, ManyCalls, NewSite } = RuledBy.cases;

it.each([
  {
    ruledBy: InstallFile.make({ key: "Forget", rule: "ask" }),
    clean: "Asks because goodbots.yaml says Forget: ask.",
    marked:
      "Asks because goodbots.yaml says Forget: ask. This thread has read text from a web search, which may be what asked for this.",
  },
  {
    ruledBy: ManyCalls.make({ count: 20 }),
    clean:
      "Asks because this is the 20th time in this turn that the agent uses this tool. It asks at every 10th. If you stop here, this call doesn't run and the agent stops.",
    marked:
      "Asks because this is the 20th time in this turn that the agent uses this tool. It asks at every 10th. If you stop here, this call doesn't run and the agent stops. This thread has read text from a web search, which may be what asked for this.",
  },
  {
    ruledBy: NewSite.make({ site: "away.example", redirectedFrom: "docs.example" }),
    clean:
      "Asks because away.example is new to this thread: docs.example redirects there. Following it can tell that site what the agent read.",
    marked:
      "Asks because away.example is new to this thread: docs.example redirects there. Following it can tell that site what the agent read. This thread has read text from a web search, which may be what asked for this.",
  },
])("says once a thread has read outside text that it may have asked: $clean", (row) => {
  expect(whyAsked({ ruledBy: row.ruledBy })).toBe(row.clean);
  expect(whyAsked({ ruledBy: row.ruledBy, read })).toBe(row.marked);
});

it.each([
  {
    ruledBy: AgentFile.make({ key: "Remember", rule: "ask-after-outside" }),
    said: "Asks because the agent's file says Remember: ask-after-outside, and this thread has read text from a web search.",
  },
  {
    ruledBy: NewSite.make({ site: "news.example", foundOn: "docs.example" }),
    said: "Asks because news.example is new to this thread: the link was found on docs.example. Following it can tell that site what the agent read.",
  },
])("doesn't say it twice when the reason does: $said", ({ ruledBy, said }) => {
  expect(whyAsked({ ruledBy, read })).toBe(said);
});

it.each([
  { ruledBy: Default.make({}), said: "Allowed by default: no rule covers this tool." },
  {
    ruledBy: AgentFile.make({ key: "send-mail", rule: "allow" }),
    said: "Allowed because the agent's file says send-mail: allow.",
  },
  {
    ruledBy: InstallFile.make({ key: "default", rule: "ask-after-outside" }),
    said: "Allowed because goodbots.yaml says default: ask-after-outside, and this thread had read no outside text.",
  },
])("says what let a call go ahead: $said", ({ ruledBy, said }) => {
  expect(whyUnasked(ruledBy)).toBe(said);
});

const memory = (n: number) =>
  Given.cases.Memory.make({
    memoryId: MemoryId.make(`mem_00000000-0000-7000-8000-00000000000${n}`),
    origins: [Origin.cases.Tool.make({ name: "WebSearch" })],
  });

const status = Given.cases.Status.make({
  origins: [Origin.cases.Client.make({ client: "claude-code" })],
});

it.each<{ given: AllGiven; said: string }>([
  { given: [memory(1)], said: "a memory saved after reading text from a web search" },
  {
    given: [status, memory(1), memory(2)],
    said: "2 memories saved after reading text from a web search, and a status that may come from claude-code, outside goodbots",
  },
])(
  "says what gave a thread outside text, and that it read some when it did: $said",
  ({ given, said }) => {
    const afterOutside = AgentFile.make({ key: "Book", rule: "ask-after-outside" });

    expect(whyAsked({ ruledBy: afterOutside, given })).toBe(
      `Asks because the agent's file says Book: ask-after-outside, and this thread was given ${said}.`,
    );
    expect(whyAsked({ ruledBy: afterOutside, read, given })).toBe(
      `Asks because the agent's file says Book: ask-after-outside, and this thread has read text from a web search, and was given ${said}.`,
    );
    expect(whyAsked({ ruledBy: InstallFile.make({ key: "Book", rule: "ask" }), given })).toBe(
      `Asks because goodbots.yaml says Book: ask. This thread was given ${said}, which may be what asked for this.`,
    );
  },
);

it("says what a thread was given beside a link to a new site, which says only where the link was read", () => {
  const ruledBy = NewSite.make({ site: "news.example", foundOn: "docs.example" });

  expect(whyAsked({ ruledBy, read, given: [memory(1)] })).toBe(
    "Asks because news.example is new to this thread: the link was found on docs.example. Following it can tell that site what the agent read. This thread was given a memory saved after reading text from a web search, which may be what asked for this.",
  );
});
