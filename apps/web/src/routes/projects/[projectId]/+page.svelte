<script lang="ts">
  import { page } from "$app/state";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Offline from "#lib/page/Offline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { listLinks } from "#lib/links/links.remote.ts";
  import ProjectLinks from "#lib/projects/ProjectLinks.svelte";
  import ProjectNext from "#lib/projects/ProjectNext.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectTasks from "#lib/projects/ProjectTasks.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import ProjectWork from "#lib/projects/ProjectWork.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { listTasks } from "#lib/tasks/tasks.remote.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  // Kept current by the layouts.
  const project = $derived(await getProject(page.params.projectId ?? ""));

  // On its own, so the parts below read again for another project only, not each time this one is read.
  const projectId = $derived(project.id);

  const threads = $derived(await listThreads());
  const waiting = $derived(await waitingOnYou());

  const tasks = $derived(await listTasks(projectId));
  const links = $derived(await listLinks(projectId));

  const hasTasks = $derived(tasks.some(({ isRemoved }) => !isRemoved));
  const hasLinks = $derived(links.some(({ isRemoved }) => !isRemoved));

  const hasThread = $derived(threads.some((thread) => thread.projectId === projectId));

  const isNew = $derived(
    !hasThread &&
      !hasTasks &&
      !hasLinks &&
      waiting.every((approval) => approval.project?.id !== projectId),
  );

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<PageColumn isWide>
  <div class="grid grid-cols-1 gap-4">
    <ProjectStatus {project} {isNew} bind:headline />
    <Offline />
    <ProjectWork {projectId} {headline} />
  </div>

  {#if isNew}
    <EmptyScreen isAlone={false}
      >Write below what this project is for. What your agents do in it, and what needs you, shows
      here.</EmptyScreen
    >
  {/if}

  <div class="grid grid-cols-1 gap-5">
    <WaitingOnYou {projectId} {headline} />
    <ProjectTasks {projectId} layout={project.taskLayout} />
    <ProjectNext {projectId} />
    <ProjectLinks {projectId} />
    <ProjectThreads {projectId} />
  </div>
</PageColumn>
