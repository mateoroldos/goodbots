<script lang="ts">
  import FileTextIcon from "phosphor-svelte/lib/FileTextIcon";
  import TrashIcon from "phosphor-svelte/lib/TrashIcon";
  import { resolve } from "$app/paths";
  import { buttonVariants } from "@goodbots/ui/ui/button";
  import DeleteFile from "#lib/files/DeleteFile.svelte";
  import type { FileView } from "#lib/files/files.remote.ts";
  import { sizeWords } from "#lib/files/size-words.ts";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    file: FileView;
    /** You deleted it since the page opened: it keeps its place until you leave. */
    isDeleted: boolean;
    /** Runs as you delete it, for the list to keep its row. */
    ondelete: () => void;
  }

  let { file, isDeleted, ondelete }: Props = $props();

  let row = $state<HTMLElement>();

  const address = $derived(
    file.isPicture
      ? resolve("/files/[fileId]/picture", { fileId: file.id })
      : resolve("/files/[fileId]", { fileId: file.id }),
  );
</script>

{#snippet name()}
  <span class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-muted">
    {#if file.isPicture && !isDeleted}
      <img src={address} alt="" loading="lazy" class="size-full object-cover" />
    {:else}
      <FileTextIcon aria-hidden="true" class="size-4 text-muted-foreground" />
    {/if}
  </span>
  <span class="flex min-w-0 flex-1 items-baseline gap-1.5">
    <span
      class={[
        "truncate font-medium underline-offset-4 group-hover/name:underline",
        isDeleted && "text-muted-foreground line-through",
      ]}>{file.name}</span
    >
    {#if file.note !== undefined}<span class="max-w-2/3 shrink-0 truncate text-muted-foreground"
        >{file.note}</span
      >{/if}
  </span>
{/snippet}

<li
  bind:this={row}
  tabindex="-1"
  class="group/file grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:grid-cols-[minmax(0,1fr)_10rem_auto_2rem]"
>
  {#if isDeleted}
    <div class="flex min-w-0 items-center gap-3">{@render name()}</div>
  {:else}
    <!-- eslint-disable svelte/no-navigation-without-resolve -- `address` is resolved -->
    <a
      href={address}
      target={file.isPicture ? "_blank" : undefined}
      download={file.isPicture ? undefined : file.name}
      title={file.name}
      aria-label={file.isPicture ? undefined : `Save ${file.name}`}
      class="group/name flex min-w-0 items-center gap-3 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >{@render name()}</a
    >
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  {/if}
  <div
    class="contents text-xs text-muted-foreground max-sm:order-last max-sm:col-span-2 max-sm:flex max-sm:items-baseline max-sm:gap-4 max-sm:pl-11"
  >
    <a
      href={resolve("/threads/[threadId]", { threadId: file.thread.id })}
      title={file.thread.title}
      class="min-w-0 truncate rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:flex-1 max-sm:py-1.5"
      >{file.thread.title}</a
    >
    <span class="flex shrink-0 items-baseline gap-4 text-xs text-muted-foreground tabular-nums">
      <span role="status" class="sm:w-14 sm:text-right"
        >{isDeleted ? "Deleted" : sizeWords(file.size)}</span
      >
      <span class="w-8 text-right"><Age at={file.at} /></span>
    </span>
  </div>
  <div class="size-7 max-sm:-mr-3 max-sm:size-11">
    {#if !isDeleted}
      <!-- With a mouse it shows on the row you are on. -->
      <DeleteFile
        {file}
        class={[
          buttonVariants({ variant: "ghost", size: "icon-sm" }),
          "text-muted-foreground max-sm:size-11 [@media(hover:hover)]:not-focus-visible:not-aria-expanded:not-group-hover/file:opacity-0",
        ]}
        {ondelete}
        ondeleted={() => row?.focus({ preventScroll: true })}
        ><TrashIcon aria-hidden="true" /></DeleteFile
      >
    {/if}
  </div>
</li>
