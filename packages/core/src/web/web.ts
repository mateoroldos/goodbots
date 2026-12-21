import type { FetchFailed, Page, WebUrl } from "@goodbots/domain/web";
import type { Effect } from "effect";
import { Context } from "effect";

/** The web's pages as goodbots reads them. The adapter knows the network. */
export interface Interface {
  /** Reads the page at `url` as text, from the public web only, checking every redirect on the way. */
  readonly fetch: (url: WebUrl) => Effect.Effect<Page, FetchFailed>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Web") {}

export * as Web from "./web.ts";
