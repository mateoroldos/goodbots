import type {
  AddressNotPublic,
  AddressUnknown,
  Connection,
  ConnectionId,
  ConnectionState,
  WebReach,
} from "@goodbots/domain/connection";
import type { SignInRefused } from "@goodbots/domain/sign-in";
import type { Effect, Stream } from "effect";
import { Context } from "effect";

/** The install's connections. Their tools come from `ToolSource.Sources`. */
export interface Interface {
  /**
   * How each of `connections`, all the file has, stands now, in their order, without waiting for one that is
   * connecting. One whose line is gone is left.
   */
  readonly states: (
    connections: ReadonlyArray<Connection>,
  ) => Effect.Effect<ReadonlyArray<ConnectionState>>;
  /** Refuses `url` unless it leads to the web, with https, and nowhere on your own network. */
  readonly checkPublic: (url: string) => Effect.Effect<void, AddressNotPublic | AddressUnknown>;
  /** Whether you are signed in to `connection` with your browser. */
  readonly isSignedIn: (connection: Connection) => Effect.Effect<boolean>;
  /**
   * Starts a sign-in to the service of `connectionId` at `reach`, which sends your browser back to `returnTo`. The browser
   * goes to `goTo`, and has to bring `browser` back with the answer.
   */
  readonly signIn: (
    connectionId: ConnectionId,
    reach: WebReach,
    returnTo: string,
  ) => Effect.Effect<{ readonly goTo: string; readonly browser: string }, SignInRefused>;
  /** Ends the sign-in that `answer`, the address the service sent your browser to, is for, and says which it was. */
  readonly finishSignIn: (
    answer: string,
    browser: string,
  ) => Effect.Effect<ConnectionId, SignInRefused>;
  /** Deletes your sign-in here. The service may still list goodbots. */
  readonly signOut: (connectionId: ConnectionId) => Effect.Effect<void>;
  /** Has a connection tried again at its next use, without its pause. */
  readonly tryNow: (connectionId: ConnectionId) => Effect.Effect<void>;
  /** How many times goodbots has tried a connection, from now on: one may stand otherwise after each. */
  readonly follow: Stream.Stream<number>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Connections") {}

export * as Connections from "./connections.ts";
