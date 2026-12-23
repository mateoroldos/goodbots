<script lang="ts">
  import AgentForm from "#lib/agents/AgentForm.svelte";
  import { createAgent } from "#lib/agents/agents.remote.ts";
  import { shuffled } from "#lib/agents/face-choices.ts";

  // Of this page alone, so what you typed goes when you leave it.
  const form = createAgent.for("new");

  const start = {
    name: "",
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
