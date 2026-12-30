<script lang="ts">
  import { page } from "$app/state";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import ProjectMemories from "#lib/memory/ProjectMemories.svelte";
  import Dock from "#lib/page/Dock.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  // The layout refreshes the threads; its agents change the project's status and what is remembered. Before the read
  // below, so a change while it loads reads it again.
  afterActivity(() => [getProject(page.params.projectId ?? ""), listMemories()]);

  const project = $derived(await getProject(page.params.projectId ?? ""));
  const threads = $derived(await listThreads());

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<!-- Another project starts afresh: its box, and the approvals you just decided. -->
{#key project.id}
  <PageColumn>
    <hgroup class="grid grid-cols-1 gap-1.5">
      <!-- On a phone the header says it. -->
      <p class="flex items-center gap-2 text-sm font-medium max-md:hidden">
        <FolderIcon aria-hidden="true" class="size-4 shrink-0" /><span class="min-w-0 wrap-anywhere"
          >{project.title}</span
        >
      </p>
      <ProjectStatus
        {project}
        hasThread={threads.some(({ projectId }) => projectId === project.id)}
        bind:headline
      />
    </hgroup>

    <Dock><NewThreadBox projectId={project.id} /></Dock>
    <WaitingOnYou projectId={project.id} {headline} />
    <ProjectThreads projectId={project.id} />
    <ProjectMemories projectId={project.id} />
  </PageColumn>
{/key}
