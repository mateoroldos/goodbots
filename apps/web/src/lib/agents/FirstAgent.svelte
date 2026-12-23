<script lang="ts">
  import { agentFolder } from "#lib/agents/agents.remote.ts";

  const folder = $derived(await agentFolder());

  const example = "---\nname: Randal\n---\n\nYou are Randal, a personal agent. Be brief.";
</script>

<div class="grid grid-cols-1 content-start gap-3">
  <p class="font-medium">Create your first agent</p>
  <p class="text-muted-foreground">
    An agent is a text file you write. Save this one as <code class="wrap-anywhere"
      >{folder}/randal.md</code
    >, change what you like, and reload the page.
  </p>
  <pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm">{example}</pre>
</div>
