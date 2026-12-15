<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { decide, waitingOnYou } from "#lib/approvals/approvals.remote.ts";

  // Live: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const waiting = $derived(await waitingOnYou());
</script>

{#if waiting.length > 0}
  <section aria-labelledby="waiting" class="grid gap-3">
    <h2 id="waiting" class="text-lg font-semibold tracking-tight">Waiting on you</h2>

    <ul class="grid gap-3">
      {#each waiting as approval (approval.id)}
        <li class="grid gap-3 rounded-lg border p-4">
          <div class="grid gap-1">
            <p class="font-medium">{approval.what}</p>
            <p class="text-sm text-muted-foreground">
              {#if approval.thread}
                {approval.who} asks in
                <a
                  href={resolve("/threads/[threadId]", { threadId: approval.thread.id })}
                  class="underline underline-offset-4">{approval.thread.title}</a
                >.
              {:else}
                {approval.who} asks.
              {/if}
            </p>
            {#if approval.reason}
              <p class="text-muted-foreground">{approval.reason}</p>
            {/if}
          </div>

          <!-- The exact call it runs, so you approve what happens, not a summary of it. -->
          <div class="grid gap-1">
            <code class="text-sm">{approval.name}</code>
            <pre class="overflow-x-auto rounded bg-muted p-3 text-sm">{approval.params}</pre>
          </div>

          <div class="flex gap-2">
            <Button onclick={() => decide({ approvalId: approval.id, decision: "approved" })}
              >Approve</Button
            >
            <Button
              variant="outline"
              onclick={() => decide({ approvalId: approval.id, decision: "denied" })}>Deny</Button
            >
          </div>
        </li>
      {/each}
    </ul>
  </section>
{/if}
