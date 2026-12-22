<script lang="ts">
  import { clock } from "#lib/time/clock.svelte.ts";

  let { at }: { at: string } = $props();

  const time = clock();

  const age = $derived.by(() => {
    const minutes = Math.floor((time.now - Date.parse(at)) / 60_000);

    if (minutes < 1) {
      return "now";
    }

    if (minutes < 60) {
      return `${minutes}m`;
    }

    return minutes < 24 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
  });
</script>

<time datetime={at} class="tabular-nums">{age}</time>
