<script lang="ts">
  import TrashIcon from "phosphor-svelte/lib/TrashIcon";
  import { resolve } from "$app/paths";
  import DeleteFile from "#lib/files/DeleteFile.svelte";
  import FileChip from "#lib/files/FileChip.svelte";
  import type { SentFile } from "#lib/threads/lines.ts";

  interface Props {
    files: ReadonlyArray<SentFile>;
  }

  let { files }: Props = $props();

  const isAlone = $derived(files.length === 1);

  let list = $state<HTMLElement>();
</script>

<ul
  bind:this={list}
  tabindex="-1"
  class="flex flex-wrap items-end justify-end gap-2 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  aria-label="Files you sent"
>
  {#each files as file (file.id)}
    {@const { id, name, note, picture, isDeleted } = file}
    <li class="group/file relative min-w-0">
      {#if isDeleted}
        <FileChip {name} note="Deleted" />
      {:else if picture}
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
      {#if !isDeleted}
        <!-- With a mouse it shows on the file you are on. -->
        <DeleteFile
          {file}
          class="absolute -top-2 -right-2 grid size-6 cursor-pointer place-items-center rounded-full border bg-background text-muted-foreground outline-none after:absolute after:-inset-1 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [@media(hover:hover)]:not-focus-visible:not-aria-expanded:not-group-hover/file:opacity-0"
          ondeleted={() => list?.focus({ preventScroll: true })}
        >
          <TrashIcon aria-hidden="true" class="size-3" weight="bold" />
        </DeleteFile>
      {/if}
    </li>
  {/each}
</ul>
