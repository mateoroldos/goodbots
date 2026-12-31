<script lang="ts">
  import { settled } from "svelte";
  import { afterBot } from "#lib/activity/after-activity.svelte.ts";
  import { botTrouble } from "#lib/channels/bot-trouble.ts";
  import { telegramChannel } from "#lib/channels/channels.remote.ts";
  import ConnectBot from "#lib/channels/ConnectBot.svelte";
  import DisconnectTelegram from "#lib/channels/DisconnectTelegram.svelte";
  import LinkedChat from "#lib/channels/LinkedChat.svelte";
  import LinkPhone from "#lib/channels/LinkPhone.svelte";
  import SetupStep from "#lib/channels/SetupStep.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import SettingsNav from "#lib/settings/SettingsNav.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";

  afterBot(() => [telegramChannel()]);

  const { hasBot, bot, why, linkedTo, agentId } = $derived(await telegramChannel());

  const isLinked = $derived(linkedTo !== undefined);

  /** Whether goodbots has no token that works, so a bot comes first. */
  const needsToken = $derived(!hasBot || why === "refused");

  const standing = $derived.by(() => {
    if (why) {
      return botTrouble(why);
    }

    if (hasBot && !bot) {
      return {
        headline: "Connecting to Telegram…",
        says: "Talk to your agents and approve what needs you, from your phone.",
      };
    }

    if (!hasBot) {
      return {
        headline: "Bring goodbots to Telegram",
        says: "Talk to your agents and approve what needs you, from your phone.",
      };
    }

    return isLinked
      ? {
          headline: "Telegram is connected",
          says: "Talk to your agents there, and approve what needs you.",
        }
      : {
          headline: "Your bot is connected",
          says: "Link your phone next, so it knows you: it answers nobody else.",
        };
  });

  /** Whether the bot is one you set in the environment, which goodbots can't forget. */
  let isBotKept = $state(false);

  let headline = $state<HTMLElement>();

  const refocus = () => settled().then(() => headline?.focus());

  let focused: Element | null = null;

  // What had the focus goes as the page turns, also by itself once you tap Start on your phone.
  $effect(() => {
    void standing.headline;

    void settled().then(() => {
      if (focused?.isConnected === false && document.activeElement === document.body) {
        headline?.focus();
      }
    });
  });
</script>

<svelte:document onfocusin={() => (focused = document.activeElement)} />

<PageTitle title="Channels" />
<SettingsNav title="Channels" />

<PageColumn>
  <div role="status" class="grid gap-2">
    <Headline bind:ref={headline}>{standing.headline}</Headline>
    <p class="max-w-prose text-sm text-muted-foreground">
      <ProblemText why={standing.says} fix={undefined} />
    </p>
  </div>

  {#if linkedTo !== undefined}
    {#if needsToken}
      <ConnectBot isFirst={false} />
    {/if}
    <LinkedChat {bot} {linkedTo} {agentId} />
  {:else}
    <ol class="grid gap-8">
      {#if needsToken}
        <SetupStep number={1} title="Create your bot" state="current">
          <ConnectBot isFirst={!hasBot} />
        </SetupStep>
      {:else}
        <SetupStep
          number={1}
          title={bot ? `${bot.name}, @${bot.username}` : "Create your bot"}
          state="done"
        />
      {/if}
      {#if bot && !why}
        <SetupStep number={2} title="Link your phone" state="current"><LinkPhone /></SetupStep>
      {:else}
        <SetupStep number={2} title="Link your phone" state="later" />
      {/if}
    </ol>
  {/if}

  {#if isBotKept && hasBot && !isLinked}
    <p role="status" class="max-w-prose text-sm text-muted-foreground">
      The bot is still connected, and answers nobody: its token is in <code
        class="font-mono text-foreground">TELEGRAM_BOT_TOKEN</code
      >, where goodbots starts. Remove it there, and restart goodbots.
    </p>
  {:else if hasBot || isLinked}
    <DisconnectTelegram
      ondisconnected={(isGone) => {
        isBotKept = !isGone;
        void refocus();
      }}
    />
  {/if}
</PageColumn>
