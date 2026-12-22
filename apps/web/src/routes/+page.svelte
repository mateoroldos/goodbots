<script lang="ts">
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";

  const waiting = $derived((await waitingOnYou()).length);
</script>

<div class="grid max-w-2xl grid-cols-1 gap-10 p-8">
  <WaitingOnYou />

  <section aria-labelledby="start" class="grid max-w-md gap-4">
    <hgroup class="grid gap-1">
      <h2 id="start" class="text-lg font-semibold tracking-tight">Start a thread</h2>
      <p class="text-muted-foreground">
        Talk to an agent about one thing. It keeps the conversation.
      </p>
    </hgroup>

    <!-- Filled only when nothing waits: then writing is what the page is for. -->
    <Button
      href={resolve("/threads/new")}
      variant={waiting > 0 ? "outline" : "default"}
      class="justify-self-start">New thread</Button
    >
  </section>
</div>
