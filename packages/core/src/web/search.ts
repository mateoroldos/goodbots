import type { SearchFailed, SearchHit } from "@goodbots/domain/web";
import type { Effect } from "effect";
import { Context, Layer, Option } from "effect";

/** A search service goodbots searches the web with. Core knows none; the adapter knows them and the network. */
export interface Interface {
  /** Its name, as a search's result names it: "Exa". */
  readonly name: string;
  /** At most `limit` results, best first. */
  readonly search: (
    query: string,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<SearchHit>, SearchFailed>;
}

/**
 * The search service of this install, or none when search is off: WebSearch isn't offered then. Off is a value, so
 * whoever composes the layers says it; a composition that forgets search doesn't compile.
 */
export class Service extends Context.Service<Service, Option.Option<Interface>>()(
  "@goodbots/core/Search",
) {}

/** Search is off. */
export const off = Layer.succeed(Service, Option.none());

export * as Search from "./search.ts";
