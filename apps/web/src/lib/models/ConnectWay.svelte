<script lang="ts">
  import CommandLine from "#lib/models/CommandLine.svelte";
  import type { Way } from "#lib/models/ways.ts";

  let { way }: { way: Way } = $props();
</script>

{#if way.restarts}
  <ol class="grid list-decimal grid-cols-1 gap-3 pl-5 marker:text-muted-foreground">
    <li>On the computer goodbots runs on, press Ctrl C in its terminal to stop it.</li>
    <li>
      Start it again with your key:
      <div class="my-1.5"><CommandLine command={way.command} /></div>
      <span class="text-muted-foreground">Your key goes there, never in this page.</span>
    </li>
    <li>Come back to this page once goodbots runs.</li>
  </ol>
{:else}
  <div class="grid grid-cols-1 gap-1.5">
    <p>On the computer goodbots runs on, in its folder, run:</p>
    <CommandLine command={way.command} />
    <p class="text-muted-foreground">
      It gives you a code to enter at OpenAI, on any device, then says “Signed in.”
    </p>
  </div>
{/if}
