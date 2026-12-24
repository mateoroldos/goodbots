<script lang="ts">
  import { hydratable } from "svelte";
  import AgentForm from "#lib/agents/AgentForm.svelte";
  import { createAgent, listAgents } from "#lib/agents/agents.remote.ts";
  import { shuffled } from "@goodbots/face/choices";
  import { startingName } from "@goodbots/face/starting-names";

  // Of this page alone, so what you typed goes when you leave it.
  const form = createAgent.for("new");

  const start = {
    // The server's choice, so the page the browser takes over shows the same one.
    name: await hydratable("agent-name", async () => startingName((await listAgents()).agents)),
    face: shuffled(),
    instructions:
      "You are my personal agent. You help plan trips, keep projects moving and draft messages.\n\nAnswer in the language you are written to. Be brief: a few sentences, unless asked for more.",
  };
</script>

<AgentForm
  {form}
  {start}
  submit={(name) => `${form.pending > 0 ? "Creating" : "Create"} ${name || "agent"}`}
  again="Create it again"
>
  {#snippet beside()}
    <span class="shrink-0 text-xs text-muted-foreground">You can change all of this later.</span>
  {/snippet}
</AgentForm>
