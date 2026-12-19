<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { agentFolder, listAgents } from "#lib/agents/agents.remote.ts";
  import { startThread } from "#lib/threads/threads.remote.ts";

  /** The project the thread belongs to; without one, the thread stands on its own. */
  let { projectId }: { projectId?: string } = $props();

  const agents = $derived(await listAgents());

  const example = "---\nname: Randal\n---\n\nYou are Randal, a personal agent. Be brief.";
</script>

{#if agents.length === 0}
  {@const folder = await agentFolder()}
  <div class="grid gap-3">
    <p class="font-medium">Create your first agent</p>
    <p class="text-muted-foreground">
      An agent is a text file you write. Save this one as <code>{folder}/randal.md</code>, change
      what you like, and reload the page.
    </p>
    <pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm">{example}</pre>
  </div>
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
