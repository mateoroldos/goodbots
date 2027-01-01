<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import ProjectTabs from "#lib/projects/ProjectTabs.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  let { children }: { children: Snippet } = $props();

  // The app's layout refreshes the threads and what needs you; agents change the project's status. Before the read
  // below, so a change while it loads reads it again.
  afterActivity(() => [getProject(page.params.projectId ?? "")]);

  const project = $derived(await getProject(page.params.projectId ?? ""));
</script>

<!-- Another project starts afresh: its box, and the approvals you just decided. -->
{#key project.id}
  <ProjectTabs {project} />

  {@render children()}

  <!-- At the foot of the screen on every tab, over the page that fades out behind it. Wider
       than what is on the page, so no card seems to end in it. Taller than the screen, it scrolls
       too. `app.html` keeps what has the focus from under it. Where large text makes it cover half a phone, it stays at
       the end of the page. -->
  <div
    data-foot
    class="bottom-0 z-10 min-[17rem]:sticky mx-auto max-h-[calc(100dvh-3.5rem)] max-md:max-h-[calc(100dvh-7rem)] -mt-12 w-full max-w-272 overflow-y-auto bg-linear-to-b from-transparent to-background to-[2.75rem] pointer-events-none *:pointer-events-auto px-4 pt-12 pb-5 max-sm:px-3 max-sm:pb-foot-3"
  >
    <NewThreadBox projectId={project.id} isInProject />
  </div>
{/key}
