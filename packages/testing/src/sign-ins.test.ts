import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Connections } from "@goodbots/core/connections";
import { SignIns } from "@goodbots/core/sign-ins";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action, Actor } from "@goodbots/domain/activity";
import {
  Connection,
  ConnectionId,
  LineSecretName,
  Reach,
  SignsIn,
} from "@goodbots/domain/connection";
import { Array, Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { install, noConnections } from "./fixtures.ts";

const notes = ConnectionId.make("notes");
const mail = ConnectionId.make("mail");

const connection = (id: ConnectionId, signsIn: SignsIn) =>
  Connection.make({
    id,
    enabled: true,
    reach: Reach.cases.Web.make({ url: `https://${id}.example/mcp`, signsIn }),
  });

it.effect("signs in only to a connection without a token of its own, and records each step", () =>
  Effect.gen(function* () {
    const signIns = yield* SignIns.Service;
    const log = yield* ActivityLog.Service;
    const you = Actor.cases.You.make({});

    const { goTo } = yield* signIns.signIn(notes, "https://here.example/back");
    const other = yield* Effect.flip(signIns.signIn(mail, "https://here.example/back"));

    yield* signIns.finishSignIn("https://here.example/back?code=1", "browser", you);
    yield* signIns.signOut(notes, you);

    assert.deepStrictEqual([goTo, other._tag], ["https://notes.example/mcp", "ConnectionNotFound"]);
    assert.deepStrictEqual(
      Array.map(yield* log.latest(10), ({ action }) => action),
      [
        Action.cases.ConnectionSignedOut.make({ connectionId: notes }),
        Action.cases.ConnectionSignedIn.make({ connectionId: notes }),
      ],
    );
  }).pipe(
    Effect.provide(
      SignIns.layer.pipe(
        Layer.provideMerge(SqliteDatabase.layer({ filename: ":memory:" })),
        Layer.provide([
          layerWebCrypto,
          Layer.succeed(Connections.Service, {
            ...noConnections,
            signIn: (_, { url }) => Effect.succeed({ goTo: url, browser: "browser" }),
            finishSignIn: () => Effect.succeed(notes),
          }),
          install({
            connections: [
              connection(notes, SignsIn.cases.AsItAsks.make({})),
              connection(
                mail,
                SignsIn.cases.Token.make({ name: LineSecretName.make("MAIL_TOKEN") }),
              ),
            ],
          }),
        ]),
      ),
    ),
  ),
);
