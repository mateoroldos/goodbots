import type {
  AddressNotPublic,
  AddressUnknown,
  Connection,
  ConnectionState,
} from "@goodbots/domain/connection";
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
  /** How many times goodbots has tried a connection, from now on: one may stand otherwise after each. */
  readonly follow: Stream.Stream<number>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Connections") {}

export * as Connections from "./connections.ts";
