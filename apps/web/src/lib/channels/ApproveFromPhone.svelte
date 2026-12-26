<script lang="ts">
  import { resolve } from "$app/paths";
  import { afterBot } from "#lib/activity/after-activity.svelte.ts";
  import { telegramChannel } from "#lib/channels/channels.remote.ts";

  afterBot(() => [telegramChannel()]);

  const { linkedTo } = $derived(await telegramChannel());
</script>

{#if linkedTo === undefined}
  <p class="text-sm text-muted-foreground group-has-data-empty/page:self-center">
    <a
      href={resolve("/channels")}
      class="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >Connect Telegram</a
    > to approve from your phone.
  </p>
{/if}
