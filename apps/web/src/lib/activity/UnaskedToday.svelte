<script lang="ts">
  import { resolve } from "$app/paths";
  import { unaskedSince } from "#lib/activity/activity.remote.ts";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import { unaskedToday } from "#lib/activity/unasked.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  const dayStart = $derived(midnight(clock.now));

  // Before the read below, so a change while it loads reads it again.
  afterActivity(() => [unaskedSince(dayStart)]);

  const unasked = $derived(await unaskedSince(dayStart));
  const { subject, rest } = $derived(unaskedToday(unasked));
</script>

{#if unasked.count > 0}
  <p class="text-sm">
    <a
      href={resolve("/activity/unasked")}
      class="text-muted-foreground hover:text-foreground hover:underline max-sm:inline-block max-sm:py-3"
      ><AgentText text={subject} /> {rest}</a
    >
  </p>
{/if}
