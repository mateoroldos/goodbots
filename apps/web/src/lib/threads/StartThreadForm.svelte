<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { NativeSelect, NativeSelectOption } from "#lib/components/ui/native-select/index.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { startThread } from "#lib/threads/threads.remote.ts";

  /** The project the thread belongs to; without one, the thread stands on its own. */
  let { projectId }: { projectId?: string } = $props();

  const agents = $derived(await listAgents());
</script>

{#if agents.length === 0}
  <p>There's no agent yet. Add one to the workspace's <code>agents</code> folder.</p>
{:else}
  <form {...startThread} class="grid gap-4">
    {#if projectId}
      <input {...startThread.fields.projectId.as("hidden", projectId)} />
    {/if}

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
