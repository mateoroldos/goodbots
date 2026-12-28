<script lang="ts">
  import { page } from "$app/state";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import ProjectMemories from "#lib/memory/ProjectMemories.svelte";
  import CorrectButton from "#lib/outside/CorrectButton.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import Dock from "#lib/page/Dock.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import { checkStatus, getProject } from "#lib/projects/projects.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  // The layout refreshes the threads; its agents change the project's status and what is remembered. Before the read
  // below, so a change while it loads reads it again.
  afterActivity(() => [getProject(page.params.projectId ?? ""), listMemories()]);

  const project = $derived(await getProject(page.params.projectId ?? ""));

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<!-- Another project starts afresh: its box, and the approvals you just decided. -->
{#key project.id}
  <PageColumn>
    <hgroup class="grid grid-cols-1 gap-1.5">
      <p class="flex items-center gap-2 text-sm font-medium">
        <FolderIcon aria-hidden="true" class="size-4 shrink-0" /><span class="min-w-0 wrap-anywhere"
          >{project.title}</span
        >
      </p>
      <Headline bind:ref={headline}><AgentText text={project.status} /></Headline>
      {#if project.outside}
        <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span role="status" class="empty:hidden">{project.isChecked ? "Checked by you" : ""}</span
          >
          {#if !project.isChecked}<OutsideBadge outside={project.outside} />{/if}
          <CorrectButton
            text={project.status}
            isChecked={project.isChecked}
            onpress={async (isCorrect) => {
              await checkStatus({ projectId: project.id, status: project.storedStatus, isCorrect });
            }}
          />
        </div>
      {/if}
    </hgroup>

    <Dock><NewThreadBox projectId={project.id} /></Dock>
    <WaitingOnYou projectId={project.id} {headline} />
    <ProjectThreads projectId={project.id} />
    <ProjectMemories projectId={project.id} />
  </PageColumn>
{/key}
