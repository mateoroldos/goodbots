<script lang="ts">
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import ProjectMemories from "#lib/memory/ProjectMemories.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ProjectStatus from "#lib/projects/ProjectStatus.svelte";
  import ProjectThreads from "#lib/projects/ProjectThreads.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";

  // Its agents change what is remembered; the layout refreshes the rest. Before the read below, so a change while it
  // loads reads it again.
  afterActivity(() => [listMemories()]);

  const project = $derived(await getProject(page.params.projectId ?? ""));

  let headline = $state<HTMLElement>();
</script>

<PageTitle title={project.title} />

<PageColumn isWide>
  <ProjectStatus {project} bind:headline />

  <WaitingOnYou projectId={project.id} {headline} />
  <ProjectThreads projectId={project.id} />
  <ProjectMemories projectId={project.id} />
</PageColumn>
