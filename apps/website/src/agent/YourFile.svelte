<script lang="ts">
  import FileTextIcon from "phosphor-svelte/lib/FileTextIcon";
  import { fileOf, instructionsOf, nameOf } from "./prompt.ts";
  import { yours } from "./yours.svelte.ts";

  const name = $derived(nameOf(yours.name));
</script>

<div class="flex items-center gap-2 border-b px-5 py-3 font-mono text-[13px] text-muted-foreground">
  <FileTextIcon class="size-4" />agents/{fileOf(name)}
</div>
<div class="px-5 py-6 font-mono text-[13.5px] leading-[1.9] sm:px-7">
  <p class="text-muted-foreground">---</p>
  <p><span class="text-muted-foreground">name:</span> {name}</p>
  <p><span class="text-muted-foreground">model:</span> anthropic/claude-opus-5-5</p>
  <p class="text-muted-foreground">---</p>
  <p class="mt-5 whitespace-pre-wrap wrap-anywhere">{instructionsOf(name, yours.instructions)}</p>
</div>
