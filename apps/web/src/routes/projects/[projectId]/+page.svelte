<script lang="ts">
  import { page } from "$app/state";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Offline from "#lib/page/Offline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectNext from "#lib/projects/ProjectNext.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import ProjectWork from "#lib/projects/ProjectWork.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  // Kept current by the layouts.
  const project = $derived(await getProject(page.params.projectId ?? ""));
  const threads = $derived(await listThreads());
  const waiting = $derived(await waitingOnYou());

  const hasThread = $derived(threads.some(({ projectId }) => projectId === project.id));

  const isNew = $derived(
    !hasThread && waiting.every((approval) => approval.project?.id !== project.id),
  );

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<PageColumn isWide>
  <div class="grid grid-cols-1 gap-4">
    <ProjectStatus {project} {hasThread} bind:headline />
    <Offline />
    <ProjectWork projectId={project.id} {headline} />
  </div>

  {#if isNew}
    <EmptyScreen isAlone={false}
      >Write below what this project is for. What your agents do in it, and what needs you, shows
      here.</EmptyScreen
    >
  {/if}

  <div class="grid grid-cols-1 gap-5">
    <WaitingOnYou projectId={project.id} {headline} />
    <ProjectNext projectId={project.id} />
    <ProjectThreads projectId={project.id} />
  </div>
</PageColumn>
