<script lang="ts">
  import { page } from "$app/state";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import Offline from "#lib/page/Offline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectNext from "#lib/projects/ProjectNext.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import ProjectWork from "#lib/projects/ProjectWork.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";

  // Kept current by the layout.
  const project = $derived(await getProject(page.params.projectId ?? ""));

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<PageColumn isWide>
  <div class="grid grid-cols-1 gap-4">
    <ProjectStatus {project} bind:headline />
    <Offline />
    <ProjectWork projectId={project.id} {headline} />
  </div>

  <div class="grid grid-cols-1 gap-5">
    <WaitingOnYou projectId={project.id} {headline} />
    <ProjectNext projectId={project.id} />
    <ProjectThreads projectId={project.id} />
  </div>
</PageColumn>
