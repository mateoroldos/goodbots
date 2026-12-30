<script lang="ts">
  import { page } from "$app/state";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectNext from "#lib/projects/ProjectNext.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  // Kept current by the layout.
  const project = $derived(await getProject(page.params.projectId ?? ""));
  const threads = $derived(await listThreads());
  const hasThread = $derived(threads.some(({ projectId }) => projectId === project.id));

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<PageColumn isWide>
  <ProjectStatus {project} {hasThread} bind:headline />

  <div class="grid grid-cols-1 gap-5">
    <WaitingOnYou projectId={project.id} {headline} />
    <ProjectNext projectId={project.id} />
    <ProjectThreads projectId={project.id} />
  </div>
</PageColumn>
