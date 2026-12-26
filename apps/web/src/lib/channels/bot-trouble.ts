import type { BotTrouble } from "@goodbots/domain/channel";
import { Match } from "effect";

/** What can be wrong with the bot of a chat you linked. `gone`: goodbots has no token for it any more. */
export type Trouble = BotTrouble | "gone";

const mayNotReachYou = "what needs you may not reach your phone";

/** What is wrong with your bot, as a headline, then what it means and what you do about it, and what it costs you. */
export const botTrouble = (why: Trouble) =>
  Match.value(why).pipe(
    Match.when("gone", () => ({
      headline: "Your bot's token is gone",
      says: "Your chat is still linked. Give goodbots the token again: send BotFather `/token` to get it.",
      costs: mayNotReachYou,
    })),
    Match.when("refused", () => ({
      headline: "Telegram refuses your bot's token",
      says: "The token was changed, or the bot deleted. Send BotFather `/token` to get one that works.",
      costs: mayNotReachYou,
    })),
    Match.when("taken", () => ({
      headline: "Another program uses your bot",
      says: "Telegram gives each message to one program, so some of yours may not reach goodbots. Stop the other program, or disconnect this bot and connect one only goodbots uses. About a minute after it stops, this page says that Telegram is connected.",
      costs: "what you write and approve there may not reach goodbots",
    })),
    Match.when("unreachable", () => ({
      headline: "Telegram isn't answering",
      says: "goodbots keeps trying. What it has to tell you there is kept, and sent once Telegram answers.",
      costs: mayNotReachYou,
    })),
    Match.when("blocked", () => ({
      headline: "Your bot can't write to you",
      says: "You stopped it in Telegram, or haven't started it. Open the chat and tap Start: what goodbots has to tell you there is kept until then.",
      costs: mayNotReachYou,
    })),
    Match.exhaustive,
  );
