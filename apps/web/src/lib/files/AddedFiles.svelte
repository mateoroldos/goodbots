<script lang="ts">
  import XIcon from "phosphor-svelte/lib/XIcon";
  import { resolve } from "$app/paths";
  import FileChip from "#lib/files/FileChip.svelte";
  import type { UnsentFiles } from "#lib/files/unsent-files.svelte.ts";
  import Working from "#lib/page/Working.svelte";

  interface Props {
    files: UnsentFiles;
    /** Runs once one is taken off, and its button with it. */
    ontakenoff: () => void;
  }

  let { files, ontakenoff }: Props = $props();
</script>

<ul class="flex flex-wrap items-end gap-3 px-3 pt-3" aria-label="Files to send">
  {#each files.all as { key, name, id, isPicture, note } (key)}
    <li class={["relative", isPicture && "size-16"]}>
      {#if id === undefined}
        <span
          class="flex h-16 max-w-60 items-center gap-2 rounded-lg border bg-muted pr-4 pl-3 text-sm text-muted-foreground"
        >
          <Working />
          <span class="sr-only">Adding</span>
          <span class="truncate" title={name}>{name}</span>
        </span>
      {:else if !isPicture}
        <FileChip {name} {note} />
      {:else}
        <img
          src={resolve("/files/[fileId]/picture", { fileId: id })}
          alt={name}
          title={name}
          class="size-full rounded-lg border bg-muted object-cover"
        />
      {/if}
      <!-- Its edge is wider than it looks, for a finger. -->
      <button
        type="button"
        class="absolute -top-2 -right-2 grid size-6 cursor-pointer place-items-center rounded-full border bg-background text-muted-foreground outline-none after:absolute after:-inset-1.5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:after:-inset-2.5"
        aria-label="Take off {name}"
        onclick={() => {
          files.takeOff(key);
          ontakenoff();
        }}><XIcon aria-hidden="true" class="size-3" weight="bold" /></button
      >
    </li>
  {/each}
</ul>
