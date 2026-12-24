<script lang="ts">
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import NewAgentForm from "#lib/agents/NewAgentForm.svelte";
  import Headline from "#lib/page/Headline.svelte";
</script>

<div class="grid grid-cols-1 gap-3">
  <Headline>First, someone to work with.</Headline>
  <p class="text-sm text-muted-foreground">
    An agent has a name, a face and instructions you write.
  </p>
</div>

<BrokenFiles />
<NewAgentForm />
