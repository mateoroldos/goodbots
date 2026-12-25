import type { Stream } from "effect";
import { Context } from "effect";

/** The install's connections. Their tools come from `ToolSource.Sources`. */
export interface Interface {
  /** How many times goodbots has tried a connection, from now on: one may stand otherwise after each. */
  readonly follow: Stream.Stream<number>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Connections") {}

export * as Connections from "./connections.ts";
