import { error, invalid } from "@sveltejs/kit";
import { command, form, getRequestEvent, query } from "$app/server";
import { Connections } from "@goodbots/core/connections";
import { History } from "@goodbots/core/history";
import { Settings } from "@goodbots/core/settings";
import { SignIns } from "@goodbots/core/sign-ins";
import { Toolbox } from "@goodbots/core/toolbox";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Connection } from "@goodbots/domain/connection";
import {
  Address,
  ClientId,
  ConnectionId,
  ConnectionState,
  Reach,
  tokenAdvice,
} from "@goodbots/domain/connection";
import { NoSignIn } from "@goodbots/domain/sign-in";
import { Array, Effect, Match, Option, Result, Schema } from "effect";
import { Actor } from "@goodbots/domain/activity";
import { nameFrom } from "#lib/connections/connection-name.ts";
import { nameOf, reachOf, titleAt } from "#lib/connections/known-services.ts";
import { returnAddress } from "#lib/connections/return-address.ts";
import { stateIn } from "#lib/connections/sign-in-tabs.ts";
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

/** What you call the service of a connection: its own name when goodbots knows it, else the connection's. */
const serviceOf = ({ id, reach }: Connection) =>
  Reach.match(reach, {
    Web: ({ url }) => Option.getOrElse(titleAt(url), () => id),
    Program: () => id,
  });

const tryAgain = () => "TryAgain" as const;

/** What a connection waits for you to do, if anything. A secret you save has goodbots try at once, so it needs no button. */
const waitsFor = (state: ConnectionState) =>
  ConnectionState.match(state, {
    Off: () => undefined,
    Connecting: () => undefined,
    Connected: () => undefined,
    NeedsSecret: () => undefined,
    NeedsSignIn: ({ why }) => (why === "ended" ? ("SignInAgain" as const) : ("SignIn" as const)),
    NoAnswer: tryAgain,
    BadAnswer: tryAgain,
    Moved: tryAgain,
    Blocked: tryAgain,
    NeedsHttps: tryAgain,
    CannotStart: tryAgain,
    Stopped: tryAgain,
    Broke: tryAgain,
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
            Connection: ({ connection, state, isSignedIn, ...source }) => ({
              tools: Array.map(source.tools, shownTool),
              ...shownProblems(source),
              id: connection.id,
              title: connection.id,
              connection: {
                isOn: connection.enabled,
                service: serviceOf(connection),
                address: readable(placeOf(connection)),
                isConnecting: ConnectionState.guards.Connecting(state),
                waitsFor: waitsFor(state),
                /** Whether you signed in to it with your browser, and it still takes that. */
                isSignedIn: isSignedIn && !ConnectionState.guards.NeedsSignIn(state),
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

/**
 * What you write to add a connection. A `service` of the list has its own address, and names its secret itself; for any
 * other you give an address alone: a token's name or a command is written in the file.
 */
const Written = Schema.Struct({
  service: Schema.String,
  url: Schema.optionalKey(
    Schema.Trim.pipe(Schema.decodeTo(Address)).annotate({
      message: "Give a web address, with no password or key in it.",
    }),
  ),
  clientId: Schema.optionalKey(
    Schema.Trim.check(
      Schema.makeFilter(Schema.is(ClientId), {
        message: "Give the client's ID, never its secret.",
      }),
    ),
  ),
  /** Asked only when the service or the address gives none that is free. */
  name: Schema.optionalKey(
    Schema.Trim.check(
      Schema.makeFilter(Schema.is(ConnectionId), {
        message: "Use up to 24 lowercase letters and digits, with single dashes between them.",
      }),
    ).pipe(Schema.decodeTo(ConnectionId)),
  ),
});

/** Adds a connection, as you. */
export const addConnection = form(Schema.toStandardSchemaV1(Written), async (written, issue) => {
  const reach = Option.getOrUndefined(reachOf(written));

  if (reach === undefined) {
    return invalid("Fill in what this service needs.");
  }

  const { url } = reach;

  const connectionId =
    written.name ??
    Option.getOrUndefined(Option.orElse(nameOf(written.service), () => nameFrom(url)));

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
              `goodbots adds only public addresses with https here. For one on your own network, write \`${connectionId ?? "notes"}: ${new URL(url).href}\` under \`connections:\` in \`goodbots.yaml\`.`,
            ),
          ),
        AddressUnknown: () => invalid(issue.url("goodbots can't find that address.")),
        ConnectionIdTaken: () =>
          invalid(
            issue.name(`You have a connection named ${connectionId}. Give this one another name.`),
          ),
        SaveRefused: ({ reason }) => invalid(reason),
      }),
  );

  if (connectionId === undefined) {
    return invalid(issue.name("Give it a name: goodbots can't make one from this address."));
  }

  await listToolSources().refresh();

  return { connectionId };
});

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

/** Has goodbots try a connection again without its pause. */
export const tryConnection = command(Schema.toStandardSchemaV1(ConnectionId), (connectionId) =>
  CoreRuntime.run(Connections.Service.use((connections) => connections.tryNow(connectionId))).then(
    () => listToolSources().refresh(),
  ),
);

/**
 * The cookie that shows a sign-in ends in the browser it began in. Each has its own, by the `state` that `address`, the
 * service's or the one it sent you back to, carries: you can have two under way.
 */
const cookieOf = (address: string) => `goodbots-sign-in-${stateIn(address)}`;

/** Why a sign-in didn't happen, as you read it. */
const refusal = (why: NoSignIn) =>
  readable(
    NoSignIn.match(why, {
      NoAnswer: ({ host }) => `${host} didn't answer. Try again in a while.`,
      Unsuitable: ({ what }) => `goodbots can't sign you in there: ${what}.`,
      NeedsClient: () => "It doesn't let goodbots register itself.",
      Declined: () => "goodbots got no access, and nothing changed.",
      NotWaiting: () =>
        "This sign-in was used before, took too long, or began in another browser. If you still need it, start it again.",
    }),
  );

/** Starts a sign-in, and answers the page of the service where you allow it. */
export const startSignIn = command(
  Schema.toStandardSchemaV1(ConnectionId),
  async (connectionId) => {
    const { url, cookies } = getRequestEvent();

    const { goTo, browser } = await CoreRuntime.run(
      SignIns.Service.use((signIns) => signIns.signIn(connectionId, returnAddress(url))),
      (failure) =>
        Match.valueTags(failure, {
          ConnectionNotFound: () =>
            error(404, `goodbots.yaml has no ${connectionId} to sign in to any more.`),
          SignInRefused: ({ why }) =>
            error(
              409,
              NoSignIn.guards.NeedsClient(why)
                ? `${refusal(why)} ${tokenAdvice(connectionId)}`
                : refusal(why),
            ),
        }),
    );

    cookies.set(cookieOf(goTo), browser, {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: url.protocol === "https:",
      // Only to be rid of it: goodbots itself stops waiting sooner.
      maxAge: 3600,
    });

    return {
      goTo,
      host: new URL(goTo).host,
      /** Whether the tab it opens can end on this goodbots: else you paste its address. */
      comesBack: returnAddress(url).startsWith(`${url.origin}/`),
    };
  },
);

/** What came of a sign-in you ended there. */
const Finished = Schema.TaggedUnion({
  SignedIn: { service: Schema.String },
  Declined: { why: Schema.String },
  /** goodbots doesn't wait for it, so it says nothing about whether you are signed in. */
  Over: { why: Schema.String },
  Failed: { why: Schema.String },
});

/** Ends the sign-in that `answer`, the address the service sent your browser to, is for. */
export const finishSignIn = command(
  Schema.toStandardSchemaV1(Schema.Trim.check(Schema.isMaxLength(8192))),
  async (answer) => {
    const { cookies } = getRequestEvent();
    const cookie = cookies.get(cookieOf(answer));

    const finished = await CoreRuntime.run(
      Effect.gen(function* () {
        const signIns = yield* SignIns.Service;
        const settings = yield* Settings.Service;

        const connectionId = yield* signIns.finishSignIn(
          answer,
          cookie ?? "",
          Actor.cases.You.make({}),
        );

        const { connections } = yield* settings.current;
        const connection = Array.findFirst(connections, ({ id }) => id === connectionId);

        return Finished.cases.SignedIn.make({
          service: Option.match(connection, { onNone: () => connectionId, onSome: serviceOf }),
        });
      }).pipe(
        Effect.catchTag("SignInRefused", ({ why }) => {
          const said = { why: refusal(why) };
          const failed = Finished.cases.Failed.make({ why: `${said.why} Nothing changed.` });

          return Effect.succeed(
            NoSignIn.match(why, {
              Declined: () => Finished.cases.Declined.make(said),
              NotWaiting: () => Finished.cases.Over.make(said),
              NoAnswer: () => failed,
              Unsuitable: () => failed,
              NeedsClient: () => failed,
            }),
          );
        }),
      ),
    );

    // An address pasted by mistake can name one no cookie may have.
    if (cookie !== undefined) {
      cookies.delete(cookieOf(answer), { path: "/" });
    }

    await listToolSources().refresh();

    return finished;
  },
);

/** Deletes your sign-in to a service, as you. */
export const signOut = command(Schema.toStandardSchemaV1(ConnectionId), (connectionId) =>
  CoreRuntime.run(
    SignIns.Service.use((signIns) => signIns.signOut(connectionId, Actor.cases.You.make({}))),
  ).then(() => listToolSources().refresh()),
);
