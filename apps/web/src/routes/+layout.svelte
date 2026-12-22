<script lang="ts">
  import "../app.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import AppSidebar from "#lib/sidebar/AppSidebar.svelte";
  import { newThreadHref } from "#lib/sidebar/new-thread.ts";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";
  import { Button } from "@goodbots/ui/ui/button";
  import { SidebarInset, SidebarProvider, SidebarTrigger } from "@goodbots/ui/ui/sidebar";

  let { children } = $props();

  // Live, over the tab's one connection: a project or thread made anywhere, or a request of an agent, shows at once.
  const followed = $derived(await followInstall());

  const threads = $derived(await listThreads());

  afterActivity(
    () => followed,
    () => [listProjects(), listThreads(), waitingOnYou()],
  );
</script>

<a
  href="#content"
  class="sr-only z-50 rounded-md bg-background text-sm shadow-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-2"
  >Skip to content</a
>

<SidebarProvider class="h-dvh">
  <AppSidebar />

  <SidebarInset id="content" tabindex={-1} class="min-h-0 outline-none">
    <!-- Below a tablet's width the sidebar is a sheet; this bar opens it. -->
    <header class="flex items-center gap-2 border-b px-4 py-2 md:hidden">
      <SidebarTrigger />
      <a href={resolve("/")} class="font-serif text-lg font-medium tracking-tight">goodbots</a>
      <Button
        href={newThreadHref(page, threads)}
        variant="ghost"
        size="icon"
        class="-my-1 -mr-2 ml-auto size-11"
        aria-label="New thread"><PlusIcon /></Button
      >
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto">
      {@render children()}
    </div>
  </SidebarInset>
</SidebarProvider>
