import { resolve as resolvePath } from "node:path";
import { error, invalid } from "@sveltejs/kit";
import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { command, form, query } from "$app/server";
import { ChannelBot } from "@goodbots/core/channel-bot";
import { Channels } from "@goodbots/core/channels";
import { Actor } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { BotState, ChannelId } from "@goodbots/domain/channel";
import { saveCommand, SecretName } from "@goodbots/domain/secret";
import { Effect, Match, Option, Redacted, Schema } from "effect";
import { renderSVG } from "uqr";
import { isThisMachine } from "#lib/connections/return-address.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Secrets } from "#lib/server/secrets.ts";
import { readable } from "#lib/text/agent-text.ts";

const telegram = ChannelId.make("telegram");

const tokenName = SecretName.make("TELEGRAM_BOT_TOKEN");

/** Whether what you type on a page stays on this machine: a bot's token goes through no network. */
const canTakeToken = isThisMachine(new URL(`http://${GOODBOTS_HTTP_ORIGIN}`).hostname);

/** How Telegram stands: its bot, the chat you linked, and whom a new thread there is with. */
export const telegramChannel = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const channels = yield* Channels.Service;
      const state = yield* ChannelBot.Service.use((bot) => bot.state);
      const link = yield* channels.link(telegram);
      const agentId = yield* channels.agent(telegram);

      const { bot, why } = BotState.match(state, {
        Off: () => ({ bot: undefined, why: Option.isSome(link) ? ("gone" as const) : undefined }),
        Connecting: () => ({ bot: undefined, why: undefined }),
        Connected: ({ bot }) => ({ bot, why: undefined }),
        Failing: ({ bot, why }) => ({ bot, why }),
      });

      return {
        /** Whether goodbots has a token for a bot. */
        hasBot: !BotState.guards.Off(state),
        bot: bot && { username: bot.username, name: readable(bot.name) },
        /** Why the bot doesn't work. */
        why,
        /** What you are called there, once your chat is linked. */
        linkedTo: Option.getOrUndefined(Option.map(link, ({ name }) => readable(name))),
        agentId: Option.getOrUndefined(agentId),
        /** The command that saves a bot's token, when this page doesn't take it. */
        saveCommand: canTakeToken
          ? undefined
          : saveCommand(resolvePath(yield* Effect.orDie(Secrets.folder)), tokenName),
      };
    }),
  ),
);

/** The link that has your phone write to the bot, as this goodbots' one, and its QR code. None without a bot. */
export const phoneLink = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const bots = yield* ChannelBot.Service;
      const state = yield* bots.state;

      if (!BotState.guards.Connected(state)) {
        return undefined;
      }

      const { code } = yield* Channels.Service.use((channels) => channels.code);
      const url = bots.linkTo(state.bot, code);

      return { url, qr: `data:image/svg+xml,${encodeURIComponent(renderSVG(url, { border: 2 }))}` };
    }),
  ),
);

/** Takes what BotFather wrote, finds the bot's token in it, and connects the bot. */
export const connectBot = form(
  // The underscore keeps it out of a page Kit sends back.
  Schema.toStandardSchemaV1(Schema.Struct({ _reply: Schema.String })),
  async ({ _reply: reply }, issue) => {
    if (!canTakeToken) {
      error(403, "A bot's token is taken only on the machine goodbots runs on.");
    }

    await CoreRuntime.run(
      ChannelBot.Service.use((bot) => bot.connect(Redacted.make(reply))),
      ({ why }) =>
        invalid(
          issue._reply(
            Match.value(why).pipe(
              Match.when(
                "none",
                () =>
                  "There is no token in this, so nothing was saved. Copy BotFather's whole message, and paste it.",
              ),
              Match.when(
                "refused",
                () =>
                  "Telegram doesn't take this token, so nothing was saved. Send BotFather `/token`, and paste its answer.",
              ),
              Match.when(
                "unreachable",
                () => "Telegram didn't answer, so nothing was saved. Try again in a moment.",
              ),
              Match.when(
                "environment",
                () =>
                  "`TELEGRAM_BOT_TOKEN` is set where goodbots starts, and wins over this one. Change it there, and restart goodbots.",
              ),
              Match.exhaustive,
            ),
          ),
        ),
    );

    await telegramChannel().refresh();
  },
);

/** Forgets your chat and the bot's token. */
export const disconnectTelegram = command(async () => {
  const isGone = await CoreRuntime.run(
    Effect.gen(function* () {
      // First, so a bot that stays hears you no more.
      yield* Channels.Service.use((channels) =>
        channels.unlink(telegram, Actor.cases.You.make({})),
      );

      return yield* ChannelBot.Service.use((bot) => bot.disconnect);
      // Leaving the page doesn't stop it halfway.
    }).pipe(Effect.uninterruptible),
  );

  await telegramChannel().refresh();

  return { isGone };
});

/** Has what you write there next start a thread with this agent. */
export const talkTo = command(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(Channels.Service.use((channels) => channels.talkTo(telegram, agentId))).then(() =>
    telegramChannel().refresh(),
  ),
);
