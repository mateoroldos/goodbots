<script lang="ts">
  import FileTextIcon from "phosphor-svelte/lib/FileTextIcon";

  interface Props {
    name: string;
    /** What is worth knowing of it, such as how many pages it has. */
    note?: string | undefined;
  }

  let { name, note }: Props = $props();
</script>

<!-- A file with no picture to show, by its name. -->
<span
  class="flex h-11 max-w-60 min-w-0 items-center gap-2 rounded-lg border bg-muted pr-4 pl-3 text-sm"
  title={name}
>
  <FileTextIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
  <span class="flex min-w-0 flex-col">
    <span class="truncate">{name}</span>
    {#if note !== undefined}
      <span class="truncate text-xs text-muted-foreground">{note}</span>
    {/if}
  </span>
</span>
