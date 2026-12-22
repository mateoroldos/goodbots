<script lang="ts">
  let { at }: { at: string } = $props();

  let now = $state(Date.now());

  $effect(() => {
    const everyMinute = setInterval(() => (now = Date.now()), 60_000);

    return () => clearInterval(everyMinute);
  });

  const age = $derived.by(() => {
    const minutes = Math.floor((now - Date.parse(at)) / 60_000);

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
