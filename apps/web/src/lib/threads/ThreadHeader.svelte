<script lang="ts">
  import { resolve } from "$app/paths";
  import { tick } from "svelte";
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import RenameThread from "#lib/threads/RenameThread.svelte";
  import { conversation } from "#lib/threads/threads.remote.ts";

  let { threadId }: { threadId: string } = $props();

  const { title, isUnnamed, project, agentId, agent, readOutside } = $derived(
    await conversation(threadId),
  );

  // As the notice above the reply box says it: a file can break while the thread is open.
  const isGone = $derived(!(await listAgents()).agents.some(({ id }) => id === agentId));

  let renaming = $state(false);

  let button = $state<HTMLElement>();

  /** The form goes with the focus, so it returns to the title. */
  async function close() {
    renaming = false;
    await tick();
    button?.focus();
  }

  const quiet = "text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
</script>

<!-- On a phone this is the page's only header, so it holds the way back. -->
<header
  class="flex min-h-14 shrink-0 items-center gap-2.5 px-6 text-sm max-md:min-h-15 max-md:gap-1 max-md:py-1.5 max-md:pr-4 max-md:pl-2"
>
  <Button
    href={resolve("/")}
    variant="ghost"
    size="icon"
    class="size-11 md:hidden"
    aria-label="Back to Home"><CaretLeftIcon aria-hidden="true" class="size-5" /></Button
  >
  {#if renaming}
    <RenameThread {threadId} {title} onclose={close} />
  {:else}
    <div class="flex min-w-0 items-center gap-2.5 max-md:grid max-md:gap-0">
      <h1 class="grid min-w-0 font-medium max-md:text-base">
        <button
          bind:this={button}
          type="button"
          title="Rename {title}"
          class={[
            "truncate rounded-sm text-left underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
            isUnnamed && "text-muted-foreground",
          ]}
          onclick={() => (renaming = true)}>{title}</button
        >
      </h1>
      {#if project || readOutside}
        <!-- Beside a long title, the title and the project give way and the mark keeps its width. -->
        <div class="contents max-md:flex max-md:min-w-0 max-md:flex-wrap max-md:gap-x-2.5">
          {#if project}
            <a
              href={resolve("/projects/[projectId]", { projectId: project.id })}
              class={["flex min-w-0 items-center gap-1.5", quiet]}
            >
              <FolderIcon aria-hidden="true" class="shrink-0 max-md:hidden" />
              <span class="truncate">{project.title}</span>
            </a>
          {/if}
          {#if readOutside}
            <p class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <GlobeIcon aria-hidden="true" class="shrink-0" />Has read outside text
            </p>
          {/if}
        </div>
      {/if}
    </div>
    <a
      href={resolve("/agents/[agentId]", { agentId })}
      class={["ml-auto max-w-2/5 shrink-0 truncate pl-2", quiet]}
      >{agent}{#if isGone}&nbsp;(unavailable){/if}</a
    >
  {/if}
</header>
