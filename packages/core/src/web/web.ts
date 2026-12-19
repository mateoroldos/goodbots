import type { SearchFailed, SearchHit } from "@goodbots/domain/web";
import type { Effect, Option } from "effect";
import { Context } from "effect";

/** A search service goodbots was given a key or an address for. */
export interface Searcher {
  /** Its name, as a search's result names it: "Exa". */
  readonly name: string;
  /** At most `limit` results, best first. */
  readonly search: (
    query: string,
    limit: number,
  ) => Effect.Effect<ReadonlyArray<SearchHit>, SearchFailed>;
}

/** The web as goodbots reads it. Core knows no search service; the adapter knows them and the network. */
export interface Interface {
  /** The search service, when one is set up. With none, WebSearch isn't offered. */
  readonly searcher: Option.Option<Searcher>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Web") {}

export * as Web from "./web.ts";
