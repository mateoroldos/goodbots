<script lang="ts">
  import { seconds } from "#lib/time/clock.ts";

  let { since }: { since: string } = $props();

  const passed = $derived(Math.floor((seconds.now - Date.parse(since)) / 1000));
  const minutes = $derived(Math.floor(passed / 60));
</script>

<!-- What takes less has no need to say how long. -->
{#if passed >= 10}
  <span class="text-muted-foreground tabular-nums"
    >{#if minutes > 0}{minutes}m{/if}
    {passed % 60}s</span
  >
{/if}
