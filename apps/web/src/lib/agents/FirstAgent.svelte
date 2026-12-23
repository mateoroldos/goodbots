<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
</script>

<div class="grid grid-cols-1 justify-items-start gap-4">
  <p class="text-muted-foreground">
    An agent has a name, a face and instructions you write. Create one to start a thread with it.
  </p>
  <Button href={resolve("/new-agent")} class="max-sm:h-11">Create your first agent</Button>
</div>
