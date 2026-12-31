<script lang="ts">
  import { resolve } from "$app/paths";
  import { tick } from "svelte";
  import { IsMobile } from "@goodbots/ui/hooks/is-mobile.svelte.js";
  import ClockIcon from "phosphor-svelte/lib/ClockIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import AgentName from "#lib/agents/AgentName.svelte";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import BackButton from "#lib/page/BackButton.svelte";
  import Bar from "#lib/page/Bar.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import RenameThread from "#lib/threads/RenameThread.svelte";
  import { conversation } from "#lib/threads/threads.remote.ts";

  let { threadId }: { threadId: string } = $props();

  const { title, isUnnamed, project, schedule, agentId, agent, outside } = $derived(
    await conversation(threadId),
  );

  // As the notice above the reply box says it: a file can break while the thread is open.
  const { agents } = $derived(await listAgents());

  /** The title comes first there, for the keyboard too. */
  const isPhone = new IsMobile();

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

{#snippet of()}
  {#if project}
    <a
      href={resolve("/projects/[projectId]", { projectId: project.id })}
      class={[
        "flex min-w-0 items-center gap-2 font-medium max-md:font-normal md:max-w-1/3 md:shrink-0",
        quiet,
      ]}
    >
      <FolderIcon aria-hidden="true" class="size-4 shrink-0 max-md:hidden" />
      <span class="truncate">{project.title}</span>
    </a>
    <span aria-hidden="true" class="-mx-0.5 text-muted-foreground/60 max-md:hidden">/</span>
  {/if}
{/snippet}

<!-- On a phone this is the page's only header, so it holds the way back. -->
<Bar
  data-back
  class="flex min-h-13 items-center gap-2.5 px-6 text-sm max-md:min-h-15 max-md:gap-1 max-md:py-1.5 max-md:pr-4 max-md:pl-2"
>
  <BackButton href={resolve("/")} to="Home" />
  {#if renaming}
    <RenameThread {threadId} {title} onclose={close} />
  {:else}
    <!-- Beside a long title, the title and the project give way and the marks keep their width. On a phone they stand
         under the title. -->
    <div class="flex min-w-0 items-center gap-x-2.5 max-md:flex-wrap">
      {#if !isPhone.current}{@render of()}{/if}
      <h1 class="grid min-w-0 font-medium max-md:-order-1 max-md:basis-full max-md:text-base">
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
      {#if isPhone.current}{@render of()}{/if}
      {#if schedule}
        <a
          href={resolve("/schedules/[scheduleId]", { scheduleId: schedule.id })}
          title="A run of {schedule.title}"
          class={["flex shrink-0 items-center gap-1.5", quiet]}
        >
          <ClockIcon aria-hidden="true" class="shrink-0 max-md:hidden" />Schedule
        </a>
      {/if}
      {#if outside}
        <div class="flex shrink-0"><OutsideBadge {outside} /></div>
      {/if}
    </div>
    <a
      href={resolve("/agents/[agentId]", { agentId })}
      class={["ml-auto max-w-2/5 shrink-0 truncate pl-2", quiet]}
      ><AgentName agent={agentShown(agents, agentId)} /></a
    >
  {/if}
</Bar>
