<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import StartThreadForm from "#lib/threads/StartThreadForm.svelte";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";

  const project = $derived(await getProject(page.params.projectId ?? ""));

  // The layout refreshes the threads; the project's status changes over MCP and by its agents.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => void getProject(page.params.projectId ?? "").refresh(),
  );

  const threads = $derived(
    (await listThreads()).filter(({ projectId }) => projectId === project.id),
  );
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <hgroup class="grid gap-2">
    <h1 class="text-2xl font-semibold tracking-tight">{project.title}</h1>
    <p class="font-serif text-xl text-foreground/80">{project.status}</p>
  </hgroup>

  <section aria-labelledby="threads" class="grid gap-3">
    <h2 id="threads" class="text-sm font-medium text-muted-foreground">Threads</h2>
    {#if threads.length === 0}
      <p class="text-muted-foreground">No thread yet. Start one below.</p>
    {:else}
      <ul class="grid gap-1">
        {#each threads as thread (thread.id)}
          <li>
            <a
              href={resolve("/threads/[threadId]", { threadId: thread.id })}
              class="underline-offset-4 hover:underline">{thread.title}</a
            >
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section aria-labelledby="start" class="grid max-w-md gap-4">
    <h2 id="start" class="text-sm font-medium text-muted-foreground">Start a thread here</h2>
    <StartThreadForm projectId={project.id} />
  </section>
</div>
