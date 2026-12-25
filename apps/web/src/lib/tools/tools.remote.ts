import { query } from "$app/server";
import { Settings } from "@goodbots/core/settings";
import { Toolbox } from "@goodbots/core/toolbox";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Connection } from "@goodbots/domain/connection";
import { ConnectionState, Reach } from "@goodbots/domain/connection";
import { Array, Effect, Result } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { shownProblem } from "#lib/tools/shown-problem.ts";
import { unreadLines } from "#lib/tools/unread-lines.ts";

/** Where a connection leads, as its line says: a host, or a command. */
const placeOf = ({ reach }: Connection) =>
  Reach.match(reach, {
    Web: ({ url }) => new URL(url).host,
    Program: ({ command }) => Array.join(command, " "),
  });

const shownTool = ({ name, description, rule, readOnly }: Toolbox.Source["tools"][number]) => ({
  name,
  description: readable(description),
  rule,
  readOnly,
});

/** What is wrong, apart from what goodbots left out for a limit of its own: that needs nothing of you. */
const shownProblems = ({ problems }: Pick<Toolbox.Source, "problems">) => {
  const [limits, wrong] = Array.partition(problems, (problem) =>
    problem.isLimit ? Result.succeed(shownProblem(problem)) : Result.fail(shownProblem(problem)),
  );

  return { problems: wrong, limits };
};

/** What gives your agents tools, each with its tools and what is wrong with it. */
export const listToolSources = query(() =>
  CoreRuntime.run(
    Toolbox.Service.use((toolbox) => toolbox.sources).pipe(
      Effect.map(
        Array.map(
          Toolbox.Source.$match({
            YourTools: (source) => ({
              tools: Array.map(source.tools, shownTool),
              ...shownProblems(source),
              id: ownTools,
              title: "Your tools",
              connection: undefined,
            }),
            Connection: ({ connection, state, ...source }) => ({
              tools: Array.map(source.tools, shownTool),
              ...shownProblems(source),
              id: connection.id,
              title: connection.id,
              connection: {
                isOn: connection.enabled,
                address: readable(placeOf(connection)),
                isConnecting: ConnectionState.guards.Connecting(state),
              },
            }),
          }),
        ),
      ),
    ),
  ),
);

/** What goodbots can't use in `goodbots.yaml` that is a connection, or can hide one. */
export const listUnreadLines = query(() =>
  CoreRuntime.run(
    Settings.Service.use((settings) => settings.current).pipe(
      Effect.map(({ warnings }) => unreadLines(warnings)),
    ),
  ),
);
