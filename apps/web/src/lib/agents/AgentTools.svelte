<script lang="ts">
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import PencilSimpleIcon from "phosphor-svelte/lib/PencilSimpleIcon";
  import CalendarBlankIcon from "phosphor-svelte/lib/CalendarBlankIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import PlugIcon from "phosphor-svelte/lib/PlugIcon";
  import WrenchIcon from "phosphor-svelte/lib/WrenchIcon";
  import { agentTools, setToolRule, toolProblems } from "#lib/agents/agents.remote.ts";
  import ToolGroup from "#lib/agents/ToolGroup.svelte";
  import type { RuleChange } from "@goodbots/domain/rule";
  import { connectionRule, toolGroups, toolSources } from "#lib/agents/tool-groups.ts";
  import NotRead from "#lib/page/NotRead.svelte";
  import PageSection from "#lib/page/PageSection.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import { soon } from "#lib/soon.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Rows from "#lib/page/Rows.svelte";

  let { agent }: { agent: { readonly id: string; readonly name: string } } = $props();

  const reading = $derived(agentTools(agent.id));
  const readingProblems = $derived(toolProblems(agent.id));

  // A connection can take seconds to say what it gives, and the rest of the page doesn't wait for it.
  const first = $derived(await soon(Promise.all([reading, readingProblems])));

  const isRead = $derived(first !== undefined || (reading.ready && readingProblems.ready));
  const hasFailed = $derived(reading.error !== undefined || readingProblems.error !== undefined);

  const read = $derived(reading.current ?? first?.[0]);
  const tools = $derived(read?.tools ?? []);
  const groups = $derived(toolGroups(tools));
  const sources = $derived(toolSources(tools, readingProblems.current ?? first?.[1] ?? []));
  const faults = $derived(read?.faults);

  const cost = $derived(
    [
      faults?.hideRules && "tools ask first",
      faults?.stopVersions && "no version holds it, as a secret may be there",
    ]
      .filter(Boolean)
      .join(", and "),
  );

  async function change(change: RuleChange) {
    try {
      await setToolRule({ agentId: agent.id, ...change });
    } catch (error) {
      // The file may say something else than the page.
      agentTools(agent.id)
        .refresh()
        .catch(() => undefined);

      throw error;
    }
  }

  let part = $state<HTMLElement>();

  const icons = {
    web: GlobeIcon,
    memory: BookmarkSimpleIcon,
    instructions: PencilSimpleIcon,
    schedules: CalendarBlankIcon,
    projects: FolderIcon,
    other: WrenchIcon,
  };
</script>

<PageSection title="What {agent.name} can use">
  {#if faults && faults.lines.length > 0}
    <div class="grid gap-1 py-2.5 text-sm wrap-anywhere">
      <p>goodbots can't read all of goodbots.yaml. Until you fix it, {cost}:</p>
      <ul class="grid gap-1 text-muted-foreground">
        {#each faults.lines as fault, index (index)}
          <li><AgentText text={fault} /></li>
        {/each}
      </ul>
    </div>
  {/if}
  <div bind:this={part} tabindex="-1" class="outline-none">
    {#if isRead}
      <Rows>
        {#each groups as { kind, title, tools } (kind)}
          <ToolGroup name={title} Icon={icons[kind]} {tools} onchange={change} />
        {/each}
        {#each sources as { source, title, tools, problems } (source)}
          {@const rule = read?.connections[source]}
          <ToolGroup
            name={title}
            Icon={PlugIcon}
            {tools}
            {problems}
            all={rule && connectionRule(title, rule)}
            onchange={change}
          />
        {/each}
        {#if groups.length + sources.length === 0}
          <li class="py-2.5 text-muted-foreground">No tools: it only writes back.</li>
        {/if}
      </Rows>
    {:else if hasFailed}
      <div class="py-2.5">
        <NotRead queries={() => [reading, readingProblems]} onread={() => part?.focus()}
          >Couldn't read its tools.</NotRead
        >
      </div>
    {:else}
      <div class="py-2.5"><Waiting isLate>Asking your connections what they give</Waiting></div>
    {/if}
  </div>
</PageSection>
