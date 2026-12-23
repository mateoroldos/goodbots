import { RuledBy } from "@goodbots/domain/rule";
import { expect, it } from "vitest";
import { whyAsked } from "#lib/tools/why-asked.ts";

const { AgentFile, InstallFile, NewSite } = RuledBy.cases;

it.each([
  {
    ruledBy: InstallFile.make({ key: "Forget", rule: "ask" }),
    clean: "Asks because goodbots.yaml says Forget: ask.",
    marked:
      "Asks because goodbots.yaml says Forget: ask. This thread has read outside text, which may be what asked for this.",
  },
  {
    ruledBy: NewSite.make({ site: "away.example", redirectedFrom: "docs.example" }),
    clean:
      "Asks because away.example is new to this thread: docs.example redirects there. Following it can tell that site what the agent read.",
    marked:
      "Asks because away.example is new to this thread: docs.example redirects there. Following it can tell that site what the agent read. This thread has read outside text, which may be what asked for this.",
  },
])("says once a thread has read outside text that it may have asked: $clean", (row) => {
  expect(whyAsked({ ruledBy: row.ruledBy })).toBe(row.clean);
  expect(whyAsked({ ruledBy: row.ruledBy, readOutside: true })).toBe(row.marked);
});

it.each([
  {
    ruledBy: AgentFile.make({ key: "Remember", rule: "ask-after-outside" }),
    said: "Asks because the agent's file says Remember: ask-after-outside, and this thread has read outside text.",
  },
  {
    ruledBy: NewSite.make({ site: "news.example", foundOn: "docs.example" }),
    said: "Asks because news.example is new to this thread: the link was found on docs.example. Following it can tell that site what the agent read.",
  },
])("doesn't say it twice when the reason does: $said", ({ ruledBy, said }) => {
  expect(whyAsked({ ruledBy, readOutside: true })).toBe(said);
});
