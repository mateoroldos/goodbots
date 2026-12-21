<script lang="ts">
  import "../app.css";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import HouseIcon from "phosphor-svelte/lib/HouseIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import TrayIcon from "phosphor-svelte/lib/TrayIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import {
    Sidebar,
    SidebarContent,
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarProvider,
    SidebarTrigger,
  } from "@goodbots/ui/ui/sidebar";
  import CreateProjectDialog from "#lib/projects/CreateProjectDialog.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";

  let { children } = $props();

  // Live: the count changes as your agents ask and as you decide, from any tab.
  const waiting = $derived((await waitingOnYou()).length);
  const agents = $derived(await listAgents());
  const projects = $derived(await listProjects());
  const threads = $derived(await listThreads());

  // Live, over the tab's one connection for it: a project or thread made anywhere shows in the sidebar.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => {
      void listProjects().refresh();
      void listThreads().refresh();
    },
  );

  /** The first letter of the thread's agent, standing in for its face. */
  const initialOf = (agentId: string) =>
    agents
      .find(({ id }) => id === agentId)
      ?.name.slice(0, 1)
      .toUpperCase() ?? "?";
</script>

<a
  href="#content"
  class="sr-only z-50 rounded-md bg-background text-sm shadow-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-2"
  >Skip to content</a
>

<SidebarProvider class="h-dvh">
  <Sidebar>
    <SidebarHeader class="px-4 pt-4">
      <a href={resolve("/")} class="font-serif text-xl font-medium tracking-tight">goodbots</a>
    </SidebarHeader>

    <SidebarContent>
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={page.url.pathname === "/"}>
              {#snippet child({ props })}
                <a href={resolve("/")} {...props}><HouseIcon />Home</a>
              {/snippet}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton>
              {#snippet child({ props })}
                <a href={resolve("/")} {...props}><TrayIcon />Waiting on you</a>
              {/snippet}
            </SidebarMenuButton>
            {#if waiting > 0}
              <SidebarMenuBadge class="font-semibold text-brand">{waiting}</SidebarMenuBadge>
            {/if}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel>Projects</SidebarGroupLabel>
        <CreateProjectDialog />
        <SidebarGroupContent>
          <SidebarMenu>
            {#each projects as project (project.id)}
              <SidebarMenuItem>
                <SidebarMenuButton isActive={page.params.projectId === project.id}>
                  {#snippet child({ props })}
                    <a href={resolve("/projects/[projectId]", { projectId: project.id })} {...props}
                      ><FolderIcon /><span>{project.title}</span></a
                    >
                  {/snippet}
                </SidebarMenuButton>
              </SidebarMenuItem>
            {/each}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel>Threads</SidebarGroupLabel>
        <SidebarGroupAction title="New thread">
          {#snippet child({ props })}
            <a href={resolve("/threads/new")} {...props}
              ><PlusIcon /><span class="sr-only">New thread</span></a
            >
          {/snippet}
        </SidebarGroupAction>
        <SidebarGroupContent>
          <SidebarMenu>
            {#each threads as thread (thread.id)}
              <SidebarMenuItem>
                <SidebarMenuButton isActive={page.params.threadId === thread.id}>
                  {#snippet child({ props })}
                    <a href={resolve("/threads/[threadId]", { threadId: thread.id })} {...props}>
                      <span
                        aria-hidden="true"
                        class="grid size-4 shrink-0 place-items-center rounded-[4px] bg-foreground/75 text-[9px] font-semibold text-background"
                        >{initialOf(thread.agentId)}</span
                      >
                      <span class={[thread.isUnnamed && "text-muted-foreground"]}
                        >{thread.title}</span
                      >
                    </a>
                  {/snippet}
                </SidebarMenuButton>
              </SidebarMenuItem>
            {/each}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>
  </Sidebar>

  <SidebarInset id="content" tabindex={-1} class="min-h-0 outline-none">
    <!-- Below a tablet's width the sidebar is a sheet; this bar opens it. -->
    <header class="flex items-center gap-2 border-b px-4 py-2 md:hidden">
      <SidebarTrigger />
      <a href={resolve("/")} class="font-serif text-lg font-medium tracking-tight">goodbots</a>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto">
      {@render children()}
    </div>
  </SidebarInset>
</SidebarProvider>
