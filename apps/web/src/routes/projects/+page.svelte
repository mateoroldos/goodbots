<script lang="ts">
  import { resolve } from "$app/paths";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import RowLink from "#lib/page/RowLink.svelte";
  import Rows from "#lib/page/Rows.svelte";
  import CreateProjectDialog from "#lib/projects/CreateProjectDialog.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { noStatus } from "#lib/projects/status-words.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  // Both kept current by the layout.
  const projects = $derived(await listProjects());
  const waiting = $derived(await waitingOnYou());

  const waitingIn = (projectId: string) =>
    waiting.filter(({ project }) => project?.id === projectId).length;
</script>

<PageTitle title="Projects" />
<PageBar title="Projects" />

<PageColumn>
  {#if projects.length === 0}
    <Headline>No projects yet</Headline>
    <EmptyScreen>
      A project is a goal you hand to agents. They keep its status.
      {#snippet action()}{@render create("default")}{/snippet}
    </EmptyScreen>
  {:else}
    <header class="flex flex-wrap items-center justify-between gap-4">
      <Headline>{projects.length === 1 ? "One project" : `${projects.length} projects`}</Headline>
      {@render create("outline")}
    </header>

    <Rows>
      {#each projects as { id, title, status, hasStatus, outside, isChecked } (id)}
        {@const count = waitingIn(id)}
        <RowLink href={resolve("/projects/[projectId]", { projectId: id })} Icon={FolderIcon}>
          <span class="grid min-w-0 flex-1 gap-0.5">
            <span
              class="font-medium underline-offset-4 group-hover:underline max-md:line-clamp-2 max-md:wrap-anywhere md:truncate"
              >{title}</span
            >
            <!-- Amber where outside text may be behind it; its page says where from. -->
            <span
              class={[
                "truncate",
                outside && !isChecked ? "text-outside-foreground" : "text-muted-foreground",
              ]}
              >{#if outside && !isChecked}<span class="sr-only">From outside goodbots:&nbsp;</span
                >{/if}<AgentText text={hasStatus ? status : noStatus} /></span
            >
          </span>
          {#if count > 0}
            <span class="text-xs font-semibold text-brand tabular-nums"
              >{count}<span class="sr-only">&nbsp;waiting</span></span
            >
          {/if}
        </RowLink>
      {/each}
    </Rows>
  {/if}
</PageColumn>

{#snippet create(variant: "default" | "outline")}
  <CreateProjectDialog>
    {#snippet trigger({ props })}
      <Button {...props} {variant}><PlusIcon aria-hidden="true" />Create project</Button>
    {/snippet}
  </CreateProjectDialog>
{/snippet}
