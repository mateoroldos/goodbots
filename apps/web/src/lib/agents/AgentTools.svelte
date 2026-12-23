<script lang="ts">
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import WrenchIcon from "phosphor-svelte/lib/WrenchIcon";
  import { agentTools } from "#lib/agents/agents.remote.ts";
  import { toolGroups } from "#lib/agents/tool-groups.ts";
  import PageSection from "#lib/page/PageSection.svelte";

  let { agent }: { agent: { readonly id: string; readonly name: string } } = $props();

  const groups = $derived(toolGroups((await agentTools(agent.id)) ?? []));

  const icons = {
    web: GlobeIcon,
    memory: BookmarkSimpleIcon,
    projects: FolderIcon,
    other: WrenchIcon,
  };
</script>

<PageSection title="What {agent.name} can use">
  <ul class="divide-y text-sm">
    {#each groups as { kind, title, does, rule } (title)}
      {@const Icon = icons[kind]}
      <li class="flex items-baseline gap-3 py-2.5">
        <Icon aria-hidden="true" class="size-4 shrink-0 translate-y-0.5" />
        <div class="min-w-0 flex-1 gap-x-4 wrap-anywhere sm:flex sm:items-baseline">
          <p class="font-medium sm:min-w-20">{title}</p>
          <p class="text-muted-foreground sm:flex-1">{does}</p>
          <p class="sm:text-right">{rule}</p>
        </div>
      </li>
    {:else}
      <li class="py-2.5 text-muted-foreground">No tools: it only writes back.</li>
    {/each}
  </ul>
</PageSection>
