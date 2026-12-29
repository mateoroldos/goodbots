<script lang="ts">
  import FileTextIcon from "phosphor-svelte/lib/FileTextIcon";

  let { name }: { name: string } = $props();
</script>

<!-- A file with no picture to show, by its name. -->
<span
  class="flex h-11 max-w-60 min-w-0 items-center gap-2 rounded-lg border bg-muted px-3 text-sm"
  title={name}
>
  <FileTextIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
  <span class="truncate">{name}</span>
</span>
