<script lang="ts">
  import "../app.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  let { children } = $props();
</script>

<div class="grid h-dvh grid-cols-[15rem_minmax(0,1fr)]">
  <aside
    class="flex flex-col gap-1 overflow-y-auto border-r bg-sidebar p-3 text-sidebar-foreground"
  >
    <a href={resolve("/")} class="px-2 pb-3 text-lg font-semibold tracking-tight">goodbots</a>

    <h2 id="threads" class="px-2 pt-2 text-xs font-medium text-muted-foreground">Threads</h2>
    <nav aria-labelledby="threads" class="grid gap-0.5 text-sm">
      <a
        href={resolve("/")}
        aria-current={page.url.pathname === "/" ? "page" : undefined}
        class="rounded-md px-2 py-1.5 hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent"
        >New thread</a
      >
      {#each await listThreads() as thread (thread.id)}
        <a
          href={resolve("/threads/[threadId]", { threadId: thread.id })}
          aria-current={page.params.threadId === thread.id ? "page" : undefined}
          class="truncate rounded-md px-2 py-1.5 hover:bg-sidebar-accent aria-[current=page]:bg-sidebar-accent"
          >{thread.title}</a
        >
      {/each}
    </nav>
  </aside>

  <main class="min-h-0 overflow-y-auto">
    {@render children()}
  </main>
</div>
