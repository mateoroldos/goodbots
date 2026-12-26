<script lang="ts">
  import ArrowSquareOutIcon from "phosphor-svelte/lib/ArrowSquareOutIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { afterBot } from "#lib/activity/after-activity.svelte.ts";
  import { phoneLink } from "#lib/channels/channels.remote.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  afterBot(() => [phoneLink()]);

  /** Reads the link again while goodbots answers: a read that fails would take the page's place. */
  function refresh() {
    if (followInstall().connected) {
      void phoneLink().refresh();
    }
  }

  const link = $derived(await phoneLink());

  // A link is good for ten minutes, and goodbots has another ready after five.
  $effect(() => {
    const again = setInterval(refresh, 60_000);

    return () => clearInterval(again);
  });
</script>

<!-- A page that slept has an old link. -->
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === "visible") {
      refresh();
    }
  }}
/>

{#if link}
  <div class="grid gap-5 text-sm">
    <div class="flex items-center gap-6">
      <img
        src={link.qr}
        alt="QR code that opens your bot in Telegram"
        class="size-36 shrink-0 rounded-lg border bg-white max-sm:hidden"
      />
      <div class="grid min-w-0 justify-items-start gap-4">
        <p class="max-w-prose text-muted-foreground">
          <span class="max-sm:hidden">Scan it with your phone's camera, then tap</span>
          <span class="sm:hidden">Open the bot, then tap</span>
          <strong class="font-medium text-foreground">Start</strong> in Telegram. From then on, the bot
          answers only you.
        </p>
        <Button
          variant="outline"
          class="h-auto min-h-8 whitespace-normal max-sm:min-h-11"
          href={link.url}
          target="_blank"
          rel="external noopener noreferrer"
          >Open Telegram here <ArrowSquareOutIcon aria-hidden="true" /></Button
        >
      </div>
    </div>
    <p class="flex items-center gap-2 text-xs text-muted-foreground">
      <span
        aria-hidden="true"
        class="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse"
      ></span>Waiting for you to tap Start
    </p>
  </div>
{/if}
