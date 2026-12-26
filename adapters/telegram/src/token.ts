import { Option, Redacted } from "effect";

/** The name the token is saved under. */
export const secretName = "TELEGRAM_BOT_TOKEN";

/** The first token in `text`, such as the whole message Telegram's BotFather gave it in. */
export const findIn = (text: Redacted.Redacted): Option.Option<Redacted.Redacted> =>
  Option.map(
    Option.fromNullishOr(/(?<!\d)\d{5,20}:[\w-]{30,}/.exec(Redacted.value(text))),
    ([token]) => Redacted.make(token),
  );

export * as Token from "./token.ts";
