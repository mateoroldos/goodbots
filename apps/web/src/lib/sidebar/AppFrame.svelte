<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { afterActivity, afterTurns } from "#lib/activity/after-activity.svelte.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { watchConnection } from "#lib/page/offline.svelte.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import AppSidebar from "#lib/sidebar/AppSidebar.svelte";
  import PhoneHeader from "#lib/sidebar/PhoneHeader.svelte";
  import { lastFollowed } from "#lib/threads/last-followed.ts";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";
  import { learnTimezone } from "#lib/time/timezone.remote.ts";
  import { SidebarInset, SidebarProvider } from "@goodbots/ui/ui/sidebar";

  let { children }: { children: Snippet } = $props();

  // Held for as long as the page is open: Kit forgets a query that failed once nothing holds it, and what was tried to
  // open again with it.
  const install = followInstall();

  // Live, over the tab's one connection: an agent renamed, a project or thread made anywhere, or a request of an agent,
  // shows at once.
  const followed = $derived(await lastFollowed());

  afterActivity(
    () => [listAgents(), listProjects(), waitingOnYou()],
    () => followed,
  );

  // A thread's agent that fails has no activity.
  afterTurns(
    () => [listThreads()],
    () => followed,
  );

  let isKept = false;

  /**
   * Keeps the connection for as long as the page is open, and leaves once this browser is signed out, from here or
   * another one, or its time is up. Read again, the page sends you to sign in, or shows itself when this browser signed
   * in anew.
   */
  const keep = async () => {
    if (isKept) {
      return;
    }

    isKept = true;

    try {
      for await (const _ of install) {
        // Only its end matters here.
      }
    } catch (error) {
      if (isHttpError(error, 401)) {
        location.reload();
      }
    }

    isKept = false;
  };

  onMount(() => void keep());

  // A try that fails can end the connection again, which `keep` then sees.
  watchConnection(
    () =>
      install
        .reconnect()
        .catch(() => undefined)
        .finally(() => void keep()),
    () => install.connected,
  );

  // Only a browser knows where you are: a server's clock is often on UTC, and Telegram doesn't say. Unheard, the next
  // page you load says it again.
  onMount(
    () =>
      void learnTimezone(new Intl.DateTimeFormat().resolvedOptions().timeZone).catch(
        () => undefined,
      ),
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
