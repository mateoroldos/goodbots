<script lang="ts">
  import { resolve } from "$app/paths";
  import WarningIcon from "phosphor-svelte/lib/WarningIcon";
  import { afterBot } from "#lib/activity/after-activity.svelte.ts";
  import { botTrouble } from "#lib/channels/bot-trouble.ts";
  import { telegramChannel } from "#lib/channels/channels.remote.ts";

  afterBot(() => [telegramChannel()]);

  const { why, linkedTo } = $derived(await telegramChannel());

  const trouble = $derived(why && botTrouble(why));
</script>

<!-- That the chat you linked may not reach you. The box is there while nothing is wrong, taking no room, since a screen
     reader hears only what changes in a box it knows. -->
<div role="status" class="text-sm empty:sr-only">
  {#if linkedTo !== undefined && trouble !== undefined}
    <p class="flex gap-2">
      <WarningIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-destructive" />
      <span class="min-w-0">
        {trouble.headline}, so {trouble.costs}.
        <a
          href={resolve("/channels")}
          class="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >Open Channels</a
        >
      </span>
    </p>
  {/if}
</div>
