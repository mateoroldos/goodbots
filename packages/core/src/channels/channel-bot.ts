import type { Bot, BotState, TokenRefused } from "@goodbots/domain/channel";
import type { Effect, Redacted, Stream } from "effect";
import { Context } from "effect";

/** The bot goodbots speaks through in a channel, kept connected for as long as goodbots runs. */
export interface Interface {
  /** How it stands, now and after each change. */
  readonly follow: Stream.Stream<BotState>;
  readonly state: Effect.Effect<BotState>;
  /** The address that opens a chat with the bot on your phone, and has you send it `code`. */
  readonly linkTo: (bot: Bot, code: string) => string;
  /**
   * Finds the bot's token in `text`, which can be all its service wrote to you, asks the service whose it is, saves it
   * and connects.
   */
  readonly connect: (text: Redacted.Redacted) => Effect.Effect<Bot, TokenRefused>;
  /**
   * Disconnects the bot and deletes the token goodbots saved. Answers false for one the environment gives, which stays
   * and stays connected.
   */
  readonly disconnect: Effect.Effect<boolean>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ChannelBot") {}

export * as ChannelBot from "./channel-bot.ts";
