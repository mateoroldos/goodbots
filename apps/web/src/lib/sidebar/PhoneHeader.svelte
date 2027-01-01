<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import EqualsIcon from "phosphor-svelte/lib/EqualsIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import Bar from "#lib/page/Bar.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { newThreadHref } from "#lib/sidebar/new-thread.ts";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import { Button } from "@goodbots/ui/ui/button";
  import { useSidebar } from "@goodbots/ui/ui/sidebar";

  const sidebar = useSidebar();

  const threads = $derived(await listThreads());
  const waiting = $derived((await waitingOnYou()).length);
  const projects = $derived(await listProjects());

  /** The project you are looking at, which the header names. */
  const project = $derived(projects.find(({ id }) => id === page.params.projectId));
</script>

<!-- Below a tablet's width the sidebar is a sheet; this bar opens it. A page with a way back has its own. -->
<Bar
  class={[
    "grid h-14 items-center gap-1 px-2 group-has-data-back/main:hidden md:hidden",
    project === undefined
      ? "grid-cols-[auto_1fr_auto]"
      : "grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)]",
  ]}
>
  <Button
    variant="ghost"
    class="h-11 min-w-11 justify-self-start px-3"
    aria-haspopup="dialog"
    aria-expanded={sidebar.openMobile}
    onclick={() => sidebar.toggle()}
    ><EqualsIcon aria-hidden="true" class="size-5" /><span class="sr-only">Menu</span>
    {#if waiting > 0}
      <span class="text-xs font-semibold text-brand tabular-nums"
        >{waiting}<span class="sr-only">&nbsp;waiting</span></span
      >
    {/if}</Button
  >
  {#if project}
    <p class="flex min-w-0 items-center gap-2 text-sm font-medium">
      <FolderIcon aria-hidden="true" class="size-4 shrink-0" /><span
        class="line-clamp-2 min-w-0 wrap-anywhere">{project.title}</span
      >
    </p>
  {:else}
    <a href={resolve("/")} class="justify-self-start"><Wordmark /></a>
  {/if}
  <Button
    href={newThreadHref(page, threads)}
    variant="ghost"
    size="icon"
    class="size-11 justify-self-end"
    aria-label="New thread"><PlusIcon aria-hidden="true" class="size-5" /></Button
  >
</Bar>
