<script lang="ts">
  import { resolve } from "$app/paths";
  import FileChip from "#lib/files/FileChip.svelte";
  import type { SentFile } from "#lib/threads/lines.ts";

  interface Props {
    files: ReadonlyArray<SentFile>;
  }

  let { files }: Props = $props();

  const isAlone = $derived(files.length === 1);
</script>

<ul class="flex flex-wrap items-end justify-end gap-2" aria-label="Files you sent">
  {#each files as { id, name, note, picture } (id)}
    <li class="min-w-0">
      {#if picture}
        <!-- Each is held to 20 or 10 rem high by its width: held by its height, it would take no space until it loads. -->
        <a
          href={resolve("/files/[fileId]/picture", { fileId: id })}
          target="_blank"
          class="block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          style:max-width="{((isAlone ? 20 : 10) * picture.width) / picture.height}rem"
        >
          <img
            src={resolve("/files/[fileId]/picture", { fileId: id })}
            alt={name}
            width={picture.width}
            height={picture.height}
            class="rounded-xl border"
          />
        </a>
      {:else}
        <a
          href={resolve("/files/[fileId]", { fileId: id })}
          download={name}
          aria-label="Save {name}"
          class="block rounded-lg outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <FileChip {name} {note} />
        </a>
      {/if}
    </li>
  {/each}
</ul>
