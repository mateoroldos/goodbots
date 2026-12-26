<script lang="ts">
  import CommandLine from "#lib/models/CommandLine.svelte";
  import type { Way } from "#lib/models/ways.ts";

  let { way }: { way: Way } = $props();
</script>

<div class="grid grid-cols-1 gap-1.5">
  <p>With {way.takes}: on the computer goodbots runs on, in its folder, run</p>
  <CommandLine command={way.command} />
  <p class="text-muted-foreground">{way.then}</p>
</div>
