<script lang="ts">
  import type { Snippet } from "svelte";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import AppSidebar from "#lib/sidebar/AppSidebar.svelte";
  import PhoneHeader from "#lib/sidebar/PhoneHeader.svelte";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";
  import { SidebarInset, SidebarProvider } from "@goodbots/ui/ui/sidebar";

  let { children }: { children: Snippet } = $props();

  // Live, over the tab's one connection: an agent renamed, a project or thread made anywhere, or a request of an agent,
  // shows at once.
  const followed = $derived(await followInstall());

  afterActivity(
    () => [listAgents(), listProjects(), listThreads(), waitingOnYou()],
    () => followed,
  );

  const listed = $derived(JSON.stringify(listAgents().current?.broken));
  const isBehind = $derived(listed !== undefined && listed !== JSON.stringify(followed.broken));

  // The agents can be read while a file is half-saved, which the connection, looking every two seconds, never sees. So
  // when the two still disagree after it looked again, the agents are read again.
  $effect(() => {
    if (isBehind) {
      const again = setInterval(() => void listAgents().refresh(), 2500);

      return () => clearInterval(again);
    }

    return undefined;
  });
</script>

<a
  href="#content"
  class="sr-only z-50 rounded-md bg-background text-sm shadow-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-2"
  >Skip to content</a
>

<!-- The window scrolls, not a box in it, so Kit opens each page at its top and Back returns to your place. -->
<SidebarProvider>
  <AppSidebar />

  <SidebarInset id="content" tabindex={-1} class="min-w-0 outline-none">
    <!-- A thread has its own, with a way back, unless it couldn't be read. -->
    {#if page.params.threadId === undefined || page.error}
      <PhoneHeader />
    {/if}
    {@render children()}
  </SidebarInset>
</SidebarProvider>
