<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import AppSidebar from "#lib/sidebar/AppSidebar.svelte";
  import PhoneHeader from "#lib/sidebar/PhoneHeader.svelte";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";
  import christmasMark from "@goodbots/ui/brand/mark-christmas.svg?url&no-inline";
  import christmas from "@goodbots/ui/brand/christmas.js?raw";
  import mark from "@goodbots/ui/brand/mark.svg?url&no-inline";
  import { SidebarInset, SidebarProvider } from "@goodbots/ui/ui/sidebar";

  let { children } = $props();

  // As text, since the script changes the link before Svelte takes over the page.
  const tabIcon = `<link rel="icon" type="image/svg+xml" href="${mark}" data-christmas="${christmasMark}"><script>${christmas}</${"script"}>`;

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

<!-- eslint-disable-next-line svelte/no-at-html-tags -- our own files -->
<svelte:head>{@html tabIcon}</svelte:head>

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
