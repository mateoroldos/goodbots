<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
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

  /**
   * Keeps the connection for as long as the page is open, and leaves once this browser is signed out, from here or
   * another one, or its time is up. Read again, the page sends you to sign in, or shows itself when this browser signed
   * in anew. An `$effect` on the query's `error` never runs: the `await` above fails with it.
   *
   * Kit opens a lost connection again by itself, but stops at an answer that isn't goodbots': the 502 of a proxy in
   * front of it, while it is stopped.
   */
  onMount(() => {
    let again: ReturnType<typeof setTimeout>;

    const keep = async () => {
      try {
        for await (const _ of followInstall()) {
          // Only its end matters here.
        }
      } catch (error) {
        if (isHttpError(error, 401)) {
          location.reload();

          return;
        }
      }

      again = setTimeout(() => {
        // A try that fails ends the connection again, which `keep` then sees.
        followInstall()
          .reconnect()
          .catch(() => undefined)
          .finally(() => void keep());
      }, 5000);
    };

    void keep();

    return () => clearTimeout(again);
  });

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
