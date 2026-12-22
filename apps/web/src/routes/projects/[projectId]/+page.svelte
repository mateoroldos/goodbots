<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { Button } from "@goodbots/ui/ui/button";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";

  // The layout refreshes the threads; the project's status changes over MCP and by its agents. Before the read below,
  // so a change while it loads reads it again.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [getProject(page.params.projectId ?? "")],
  );

  const project = $derived(await getProject(page.params.projectId ?? ""));

  const threads = $derived(
    (await listThreads()).filter(({ projectId }) => projectId === project.id),
  );
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <hgroup class="grid gap-2 wrap-anywhere">
    <h1 class="text-2xl font-semibold tracking-tight">{project.title}</h1>
    <p class="font-serif text-xl text-foreground/80">{project.status}</p>
  </hgroup>

  <section aria-labelledby="threads" class="grid gap-3">
    <h2 id="threads" class="text-sm font-medium text-muted-foreground">Threads</h2>
    {#if threads.length === 0}
      <p class="text-muted-foreground">No thread yet. Start one below.</p>
    {:else}
      <ul class="grid gap-1 wrap-anywhere">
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

  <Button href={`${resolve("/threads/new")}?projectId=${project.id}`} class="justify-self-start"
    >New thread here</Button
  >
</div>
