import { Context } from "effect";

/** How a channel says what the web app shows, so both use the same words. */
export interface Interface {
  /** The web app, by name: a link when it has an address your phone can open. */
  readonly app: string;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ChannelWords") {}

export * as ChannelWords from "./channel-words.ts";
