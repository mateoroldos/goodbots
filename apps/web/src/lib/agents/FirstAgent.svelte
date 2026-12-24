<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
</script>

<div class="grid grid-cols-1 justify-items-start gap-4">
  <BrokenFiles />
  <p class="text-muted-foreground">
    An agent has a name, a face and instructions you write. Create one to start a thread with it.
  </p>
  <Button href={resolve("/new-agent")} class="max-sm:h-11">Create your first agent</Button>
</div>
