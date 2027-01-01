<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import CalendarBlankIcon from "phosphor-svelte/lib/CalendarBlankIcon";
  import FilesIcon from "phosphor-svelte/lib/FilesIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import HouseIcon from "phosphor-svelte/lib/HouseIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import PulseIcon from "phosphor-svelte/lib/PulseIcon";
  import RobotIcon from "phosphor-svelte/lib/RobotIcon";
  import SlidersHorizontalIcon from "phosphor-svelte/lib/SlidersHorizontalIcon";
  import TrayIcon from "phosphor-svelte/lib/TrayIcon";
  import { MediaQuery } from "svelte/reactivity";
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    useSidebar,
  } from "@goodbots/ui/ui/sidebar";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { offline } from "#lib/page/offline.svelte.ts";
  import CreateProjectDialog from "#lib/projects/CreateProjectDialog.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { isNewThreadKey, newThreadHref } from "#lib/sidebar/new-thread.ts";
  import { settingsPages } from "#lib/settings/settings-pages.ts";
  import SidebarLink from "#lib/sidebar/SidebarLink.svelte";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";
  import { isStarting } from "#lib/threads/drafts.svelte.ts";
  import { lastFollowed } from "#lib/threads/last-followed.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import Age from "#lib/time/Age.svelte";

  const sidebar = useSidebar();

  /** Settings lists its pages beside the one you are on, or first, where there is no room for both. */
  const hasRoomBeside = new MediaQuery("min-width: 64rem", true);

  const inSettings: ReadonlyArray<string> = [
    resolve("/settings"),
    ...settingsPages.map(({ href }) => href),
  ];

  // Kept current by the layout: the counts change as your agents ask and as you decide, from any tab.
  const waiting = $derived(await waitingOnYou());
  const working = $derived((await lastFollowed()).working);
  const { agents } = $derived(await listAgents());
  const projects = $derived(await listProjects());
  const threads = $derived(await listThreads());

  const waitingIn = (projectId: string) =>
    waiting.filter(({ project }) => project?.id === projectId).length;

  const waitingInThread = (threadId: string) =>
    waiting.filter(({ thread }) => thread?.id === threadId).length;
</script>

<svelte:window
  onkeydown={(event) => {
    // Until the thread you just started has the focus, a C is the start of what you write there.
    if (isNewThreadKey(event) && !isStarting()) {
      event.preventDefault();
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- `newThreadHref` resolves it
      void goto(newThreadHref(page, threads));
    }
  }}
/>

<!-- A phone has the bar in its place. -->
{#if !sidebar.isMobile}
  <!-- On a phone on its side it fills the space beside the notch too, and its links keep clear of it. -->
  <Sidebar
    class="w-[calc(var(--sidebar-width)+env(safe-area-inset-left))] bg-sidebar pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
  >
    <!-- On a short screen, as a phone on its side, all of it scrolls: the list alone would be a few pixels high. -->
    <nav
      aria-label="Main"
      class="flex min-h-0 flex-1 flex-col [@media(height<34rem)]:overflow-y-auto"
    >
      <SidebarHeader class="gap-4 p-2 pt-4">
        <a href={resolve("/")} class="w-fit px-2"><Wordmark /></a>
        <Button
          href={newThreadHref(page, threads)}
          variant="outline"
          class="justify-start gap-2 px-2"
          aria-keyshortcuts="c"
        >
          <PlusIcon aria-hidden="true" />New thread
          <kbd aria-hidden="true" class="ml-auto font-sans text-xs text-muted-foreground">C</kbd>
        </Button>
      </SidebarHeader>

      <SidebarGroup>
        <SidebarMenu>
          <SidebarLink href={resolve("/")} isActive={page.url.pathname === "/"}>
            <HouseIcon aria-hidden="true" />Home
          </SidebarLink>
          <SidebarLink
            href={resolve("/needs-you")}
            isActive={page.url.pathname === "/needs-you"}
            waiting={waiting.length}
          >
            <TrayIcon aria-hidden="true" />Needs you
          </SidebarLink>
          <SidebarLink
            href={resolve("/schedules")}
            isActive={page.url.pathname.startsWith("/schedules")}
          >
            <CalendarBlankIcon aria-hidden="true" />Schedules
          </SidebarLink>
        </SidebarMenu>
      </SidebarGroup>

      <!-- Only your projects and threads scroll: what needs you stays in sight. -->
      <SidebarContent
        class="scroll-fade-y [@media(height<34rem)]:flex-none [@media(height<34rem)]:overflow-visible"
      >
        <SidebarGroup>
          <SidebarGroupLabel class="text-muted-foreground">Projects</SidebarGroupLabel>
          <CreateProjectDialog>
            {#snippet trigger({ props })}
              <SidebarGroupAction {...props} title="Create project"
                ><PlusIcon aria-hidden="true" /><span class="sr-only">Create project</span
                ></SidebarGroupAction
              >
            {/snippet}
          </CreateProjectDialog>
          <SidebarGroupContent>
            <SidebarMenu>
              {#each projects as project (project.id)}
                <SidebarLink
                  href={resolve("/projects/[projectId]", { projectId: project.id })}
                  isActive={page.params.projectId === project.id}
                  waiting={waitingIn(project.id)}
                >
                  <FolderIcon aria-hidden="true" /><span class="truncate">{project.title}</span>
                </SidebarLink>
              {/each}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {#if threads.length > 0}
          <SidebarGroup>
            <SidebarGroupLabel class="text-muted-foreground">Threads</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {#each threads as thread (thread.id)}
                  <SidebarLink
                    href={resolve("/threads/[threadId]", { threadId: thread.id })}
                    isActive={page.params.threadId === thread.id}
                    waiting={waitingInThread(thread.id)}
                  >
                    <span class="relative shrink-0">
                      <AgentFace
                        agent={agents.find(({ id }) => id === thread.agentId) ?? {
                          name: thread.agentId,
                        }}
                      />
                      {#if working.includes(thread.id) && !offline.current}
                        <span
                          class="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-success ring-2 ring-sidebar"
                          ><span class="sr-only">Working:</span></span
                        >
                      {/if}
                    </span>
                    <span class="truncate">{thread.title}</span>
                    {#snippet end()}
                      <span class="text-xs text-muted-foreground"
                        ><Age at={thread.startedAt} /></span
                      >
                    {/snippet}
                  </SidebarLink>
                {/each}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        {/if}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarLink
            href={resolve("/agents")}
            isActive={/^\/(agents|new-agent)/.test(page.url.pathname)}
          >
            <RobotIcon aria-hidden="true" />Agents
          </SidebarLink>
          <SidebarLink href={resolve("/memory")} isActive={page.url.pathname.startsWith("/memory")}>
            <BookmarkSimpleIcon aria-hidden="true" />Memory
          </SidebarLink>
          <SidebarLink href={resolve("/files")} isActive={page.url.pathname === "/files"}>
            <FilesIcon aria-hidden="true" />Files
          </SidebarLink>
          <SidebarLink
            href={resolve("/activity")}
            isActive={page.url.pathname.startsWith("/activity")}
          >
            <PulseIcon aria-hidden="true" />Activity
          </SidebarLink>
          <SidebarLink
            href={hasRoomBeside.current ? resolve("/general") : resolve("/settings")}
            pages={inSettings}
            isActive={inSettings.includes(page.url.pathname)}
          >
            <SlidersHorizontalIcon aria-hidden="true" />Settings
          </SidebarLink>
        </SidebarMenu>
      </SidebarFooter>
    </nav>
  </Sidebar>
{/if}
