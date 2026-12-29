<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import type { UnsentFiles } from "#lib/files/unsent-files.svelte.ts";

  let { files }: { files: UnsentFiles } = $props();

  let picker = $state<HTMLInputElement>();
</script>

<Button
  variant="ghost"
  size="icon"
  class="rounded-full text-muted-foreground max-md:size-11"
  aria-label="Add files"
  onclick={() => picker?.click()}><PlusIcon aria-hidden="true" /></Button
>
<!-- It names each kind, never `image/*`: an iPhone then hands over a photo as a JPEG, not in its own HEIC. -->
<input
  bind:this={picker}
  type="file"
  multiple
  accept="image/jpeg,image/png,image/webp,image/gif"
  class="hidden"
  onchange={({ currentTarget }) => {
    void files.add([...(currentTarget.files ?? [])]);

    // Or the same file, taken off and picked again, would be no change.
    currentTarget.value = "";
  }}
/>
