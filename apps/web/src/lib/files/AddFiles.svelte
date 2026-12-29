<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import type { UnsentFiles } from "#lib/files/unsent-files.svelte.ts";

  interface Props {
    files: UnsentFiles;
    /** Whom the message is for. */
    agentId: string | undefined;
  }

  let { files, agentId }: Props = $props();

  /** What the picker offers first. Whatever you add another way is read all the same, by its bytes. */
  const kinds = [
    "image/jpeg,image/png,image/webp,image/gif",
    "application/pdf,.pdf",
    "audio/*,.m4a,.mp3,.ogg,.opus,.wav,.flac",
    "text/*,.txt,.md,.csv,.tsv,.log,.json,.yaml,.yml,.toml,.xml,.html,.css,.sql,.sh",
    ".js,.jsx,.ts,.tsx,.svelte,.vue,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.h,.cpp,.cs,.php",
  ].join();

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
  accept={kinds}
  class="hidden"
  onchange={({ currentTarget }) => {
    void files.add([...(currentTarget.files ?? [])], agentId);

    // Or the same file, taken off and picked again, would be no change.
    currentTarget.value = "";
  }}
/>
