import { Agents } from "@goodbots/core/agents";
import { ChannelWords } from "@goodbots/core/channel-words";
import { Links } from "@goodbots/core/links";
import { Memories } from "@goodbots/core/memories";
import { Projects } from "@goodbots/core/projects";
import { Schedules } from "@goodbots/core/schedules";
import { Settings } from "@goodbots/core/settings";
import { Tasks } from "@goodbots/core/tasks";
import { Config, Effect, Layer, Option } from "effect";
import { approvalWords } from "#lib/approvals/approval-words.ts";
import { decisionWords } from "#lib/approvals/decision-words.ts";
import { approvalPost } from "#lib/channels/approval-post.ts";
import { isThisMachine } from "#lib/connections/return-address.ts";
import { whyNotAdded } from "#lib/files/why-not-added.ts";
import { readable } from "#lib/text/agent-text.ts";
import { plain, quoted } from "#lib/text/as-markdown.ts";
import { problemOf } from "#lib/threads/lines.ts";

/** A channel's words, which are the pages' own. */
export const layer = Layer.effect(
  ChannelWords.Service,
  Effect.gen(function* () {
    const agents = yield* Agents.Service;
    const projects = yield* Projects.Service;
    const memories = yield* Memories.Service;
    const schedules = yield* Schedules.Service;
    const links = yield* Links.Service;
    const tasks = yield* Tasks.Service;
    const settings = yield* Settings.Service;
    const origin = yield* Config.option(Config.URL("GOODBOTS_HTTP_ORIGIN"));

    const app = Option.match(
      // Your phone can't open an address of this machine.
      Option.filter(origin, ({ hostname }) => !isThisMachine(hostname)),
      { onNone: () => "goodbots", onSome: ({ origin }) => `[goodbots](${origin})` },
    );

    return ChannelWords.Service.of({
      approval: Effect.fnUntraced(function* (approval) {
        const known = {
          agents: yield* agents.list,
          projects: yield* projects.list,
          memories,
          schedules,
          links,
          tasks,
          settings: yield* settings.current,
        };

        return approvalPost(yield* approvalWords(approval, known));
      }),
      decision: (decision) => decisionWords[decision],
      failure: (turn) => plain(readable(problemOf(turn))),
      instructed: ({ replace, with: next }) =>
        [
          `✏️ **Changed its instructions.** Undo it in ${app}.`,
          ...[
            ["Before:", replace],
            ["Now:", next],
          ].flatMap(([label, lines = ""]) =>
            lines.trim() === "" ? [] : [[label, "", ...quoted(readable(lines.trim()))].join("\n")],
          ),
        ].join("\n\n"),
      notAdded: (name, why) =>
        plain(
          why === "lost"
            ? `${readable(name)} wasn’t added: Telegram didn’t hand it over. Send it again.`
            : whyNotAdded(name, why),
        ),
      app,
    });
  }),
);

export * as WebChannelWords from "./channel-words.ts";
