import type { Actor } from "@goodbots/domain/activity";
import { Action, Activity, ActivityId } from "@goodbots/domain/activity";
import type { ConnectionId } from "@goodbots/domain/connection";
import { ConnectionNotFound } from "@goodbots/domain/connection";
import type { SignInRefused } from "@goodbots/domain/sign-in";
import { Array, Context, DateTime, Effect, Layer, Option, Predicate } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Settings } from "../settings/settings.ts";
import { Connections } from "./connections.ts";

/** Your sign-ins to the services of your connections, each one recorded as activity. */
export interface Interface {
  /** Starts one, as `Connections.signIn` does, for a connection that `goodbots.yaml` has with an address and no token. */
  readonly signIn: (
    connectionId: ConnectionId,
    returnTo: string,
  ) => Effect.Effect<
    { readonly goTo: string; readonly browser: string },
    ConnectionNotFound | SignInRefused
  >;
  readonly finishSignIn: (
    answer: string,
    browser: string,
    actor: Actor,
  ) => Effect.Effect<ConnectionId, SignInRefused>;
  readonly signOut: (connectionId: ConnectionId, actor: Actor) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/SignIns") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const connections = yield* Connections.Service;
    const log = yield* ActivityLog.Service;
    const random = yield* SecureRandom;
    const settings = yield* Settings.Service;

    const record = Effect.fnUntraced(function* (action: Action, actor: Actor) {
      yield* log.record(
        Activity.make({
          id: ActivityId.fromUuid(yield* random.uuidV7()),
          actor,
          action,
          createdAt: yield* DateTime.now,
        }),
      );
    });

    return Service.of({
      signIn: Effect.fn("SignIns.signIn")(function* (connectionId, returnTo) {
        const install = yield* settings.current;
        const connection = Array.findFirst(install.connections, ({ id }) => id === connectionId);

        const url = Option.flatMap(connection, ({ reach }) =>
          Predicate.isTagged(reach, "Web") && Predicate.isTagged(reach.signsIn, "AsItAsks")
            ? Option.some(reach.url)
            : Option.none(),
        );

        return yield* Option.match(url, {
          onNone: () => Effect.fail(new ConnectionNotFound({ connectionId })),
          onSome: (url) => connections.signIn(connectionId, url, returnTo),
        });
      }),
      finishSignIn: Effect.fn("SignIns.finishSignIn")(function* (answer, browser, actor) {
        const connectionId = yield* connections.finishSignIn(answer, browser);

        yield* record(Action.cases.ConnectionSignedIn.make({ connectionId }), actor);

        return connectionId;
      }, Effect.uninterruptible),
      signOut: Effect.fn("SignIns.signOut")(function* (connectionId, actor) {
        yield* connections.signOut(connectionId);
        yield* record(Action.cases.ConnectionSignedOut.make({ connectionId }), actor);
      }, Effect.uninterruptible),
    });
  }),
);

export * as SignIns from "./sign-ins.ts";
