import { error, invalid } from "@sveltejs/kit";
import { command, form, query } from "$app/server";
import { Connections } from "@goodbots/core/connections";
import { History } from "@goodbots/core/history";
import { Settings } from "@goodbots/core/settings";
import { Toolbox } from "@goodbots/core/toolbox";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Connection } from "@goodbots/domain/connection";
import {
  Address,
  ConnectionId,
  SignsIn,
  ConnectionState,
  Reach,
} from "@goodbots/domain/connection";
import { Array, Effect, Match, Option, Result, Schema } from "effect";
import { Actor } from "@goodbots/domain/activity";
import { nameFrom } from "#lib/connections/connection-name.ts";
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

/** What you write to add a connection: an address alone, as a token's name or a command is written in the file. */
const Written = Schema.Struct({
  url: Schema.Trim.pipe(Schema.decodeTo(Address)).annotate({
    message: "Give a web address, with no password or key in it.",
  }),
  /** Asked only when the address gives none that is free. */
  name: Schema.optionalKey(
    Schema.Trim.check(
      Schema.makeFilter(Schema.is(ConnectionId), {
        message: "Use up to 24 lowercase letters and digits, with single dashes between them.",
      }),
    ).pipe(Schema.decodeTo(ConnectionId)),
  ),
});

/** Adds a connection, as you. */
export const addConnection = form(
  Schema.toStandardSchemaV1(Written),
  async ({ name, url }, issue) => {
    const connectionId = name ?? Option.getOrUndefined(nameFrom(url));
    const reach = Reach.cases.Web.make({ url, signsIn: SignsIn.cases.AsItAsks.make({}) });

    // Without a name, what is wrong with the address still comes first: a name wouldn't mend it.
    await CoreRuntime.run(
      connectionId === undefined
        ? Connections.Service.use((connections) => connections.checkPublic(url))
        : History.Service.use((history) =>
            history.addConnection(connectionId, reach, Actor.cases.You.make({})),
          ),
      (failure) =>
        Match.valueTags(failure, {
          AddressNotPublic: () =>
            invalid(
              issue.url(
                `goodbots adds only public addresses with https here. For one on your own network, write \`${connectionId ?? "name"}: ${new URL(url).href}\` under \`connections:\` in \`goodbots.yaml\`.`,
              ),
            ),
          AddressUnknown: () => invalid(issue.url("goodbots can't find that address.")),
          ConnectionIdTaken: () =>
            invalid(
              issue.name(
                `You have a connection named ${connectionId}. Give this one another name.`,
              ),
            ),
          SaveRefused: ({ reason }) => invalid(reason),
        }),
    );

    if (connectionId === undefined) {
      return invalid(issue.name("Give it a name: goodbots can't make one from this address."));
    }

    await listToolSources().refresh();

    return { connectionId };
  },
);

/** Turns a connection on or off, or removes it, as you. */
export const changeConnection = command(
  Schema.toStandardSchemaV1(
    Schema.Struct({
      connectionId: ConnectionId,
      change: Schema.Literals(["turned on", "turned off", "removed"]),
    }),
  ),
  ({ connectionId, change }) =>
    CoreRuntime.run(
      History.Service.use((history) =>
        history.changeConnection(connectionId, change, Actor.cases.You.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          ConnectionNotFound: () =>
            error(404, `goodbots.yaml has no ${connectionId} any more, so nothing was changed.`),
          SaveRefused: ({ reason }) => error(409, reason),
        }),
    ).then(() => listToolSources().refresh()),
);
