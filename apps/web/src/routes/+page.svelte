<script lang="ts">
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import StartThreadForm from "#lib/threads/StartThreadForm.svelte";

  const waiting = $derived((await waitingOnYou()).length);
</script>

<div class="grid max-w-2xl grid-cols-1 gap-10 p-8">
  <div class="grid grid-cols-1 gap-6">
    <hgroup class="grid gap-1.5">
      <h1 class="font-serif text-3xl tracking-tight text-balance">
        {#if waiting === 0}
          Nothing is waiting on you.
        {:else if waiting === 1}
          One thing is waiting on you.
        {:else}
          {waiting} things are waiting on you.
        {/if}
      </h1>
      <p class="text-muted-foreground">Everything else is moving on its own.</p>
    </hgroup>

    <WaitingOnYou />
  </div>

  <section aria-labelledby="start" class="grid max-w-md gap-4">
    <hgroup class="grid gap-1">
      <h2 id="start" class="text-lg font-semibold tracking-tight">Start a thread</h2>
      <p class="text-muted-foreground">
        Talk to an agent about one thing. It keeps the conversation.
      </p>
    </hgroup>

    <StartThreadForm />
  </section>
</div>
