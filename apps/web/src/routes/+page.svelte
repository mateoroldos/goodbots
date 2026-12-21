<script lang="ts">
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import RecentActivity from "#lib/activity/RecentActivity.svelte";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";

  const waiting = $derived((await waitingOnYou()).length);
</script>

<!-- The activity sits beside the page once there is room for both, and below it before. -->
<div class="@container">
  <div
    class="grid grid-cols-1 items-start gap-10 p-8 @4xl:grid-cols-[minmax(0,42rem)_16rem] @4xl:justify-between"
  >
    <div class="grid max-w-2xl grid-cols-1 gap-10">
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

        <Button href={resolve("/threads/new")} class="justify-self-start">New thread</Button>
      </section>
    </div>

    <RecentActivity />
  </div>
</div>
