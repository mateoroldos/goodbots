<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { NativeSelect, NativeSelectOption } from "#lib/components/ui/native-select/index.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { startThread } from "#lib/threads/threads.remote.ts";

  const agents = $derived(await listAgents());
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <WaitingOnYou />

  <div class="grid max-w-md gap-6">
    <hgroup class="grid gap-1">
      <h1 class="text-2xl font-semibold tracking-tight">Start a thread</h1>
      <p class="text-muted-foreground">
        Talk to an agent about one thing. It keeps the conversation.
      </p>
    </hgroup>

    {#if agents.length === 0}
      <p>There's no agent yet. Add one to the workspace's <code>agents</code> folder.</p>
    {:else}
      <form {...startThread} class="grid gap-4">
        <div class="grid gap-2">
          <Label for="title">Title</Label>
          <Input
            id="title"
            {...startThread.fields.title.as("text")}
            placeholder="Flights for Sofi"
            required
          />
          {#each startThread.fields.title.issues() as issue (issue.message)}
            <p class="text-sm text-destructive">{issue.message}</p>
          {/each}
        </div>

        <div class="grid gap-2">
          <Label for="agent">Agent</Label>
          <NativeSelect id="agent" {...startThread.fields.agentId.as("select")}>
            {#each agents as agent (agent.id)}
              <NativeSelectOption value={agent.id}>{agent.name}</NativeSelectOption>
            {/each}
          </NativeSelect>
          {#each startThread.fields.agentId.issues() as issue (issue.message)}
            <p class="text-sm text-destructive">{issue.message}</p>
          {/each}
        </div>

        <Button type="submit" disabled={startThread.pending > 0} class="justify-self-start"
          >Start thread</Button
        >
      </form>
    {/if}
  </div>
</div>
