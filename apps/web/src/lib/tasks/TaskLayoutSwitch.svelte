<script lang="ts">
  import type { TaskLayout } from "@goodbots/domain/project";
  import KanbanIcon from "phosphor-svelte/lib/KanbanIcon";
  import ListBulletsIcon from "phosphor-svelte/lib/ListBulletsIcon";
  import { action } from "#lib/action.svelte.ts";
  import { setTaskLayout } from "#lib/projects/projects.remote.ts";

  let { projectId, layout }: { projectId: string; layout: TaskLayout } = $props();

  const layouts = [
    { layout: "list", title: "List", Icon: ListBulletsIcon },
    { layout: "columns", title: "Columns", Icon: KanbanIcon },
  ] as const;

  const choosing = action(async (layout: TaskLayout) => {
    await setTaskLayout({ projectId, layout });
  });
</script>

<div class="flex flex-wrap items-center gap-1 text-xs">
  {#if choosing.failure !== undefined}
    <p role="alert" class="text-destructive">{choosing.failure}</p>
  {/if}
  <div role="group" aria-label="Show tasks as" class="flex flex-wrap">
    {#each layouts as { layout: one, title, Icon } (one)}
      <button
        type="button"
        aria-pressed={layout === one}
        class="flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:text-foreground max-md:min-h-11"
        onclick={() => choosing.run(one)}
        ><Icon aria-hidden="true" class="size-3.5" />{title}</button
      >
    {/each}
  </div>
</div>
