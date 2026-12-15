<script lang="ts">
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
            <p>
              <span class="font-medium">{approval.who}</span> wants to run
              <code class="rounded bg-muted px-1">{approval.name}</code>
            </p>
            {#if approval.reason}
              <p class="text-muted-foreground">{approval.reason}</p>
            {/if}
          </div>

          <pre class="overflow-x-auto rounded bg-muted p-3 text-sm">{approval.params}</pre>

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
