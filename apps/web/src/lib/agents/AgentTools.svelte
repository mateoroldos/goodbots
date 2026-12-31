<script lang="ts">
  import Failure from "#lib/page/Failure.svelte";
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import PencilSimpleIcon from "phosphor-svelte/lib/PencilSimpleIcon";
  import CalendarBlankIcon from "phosphor-svelte/lib/CalendarBlankIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import WrenchIcon from "phosphor-svelte/lib/WrenchIcon";
  import { agentTools, setToolRule, toolProblems } from "#lib/agents/agents.remote.ts";
  import ToolRule from "#lib/agents/ToolRule.svelte";
  import type { RuleChange } from "@goodbots/domain/rule";
  import { ruleWords, toolGroups, toolSources } from "#lib/agents/tool-groups.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import { soon } from "#lib/soon.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import SourceTools from "#lib/tools/SourceTools.svelte";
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

  const icons = {
    web: GlobeIcon,
    memory: BookmarkSimpleIcon,
    instructions: PencilSimpleIcon,
    schedules: CalendarBlankIcon,
    projects: FolderIcon,
    other: WrenchIcon,
  };
</script>

{#snippet ruleOf(tool: (typeof groups)[number]["tools"][number])}
  {#if tool.isFixed}
    <p class="shrink-0">{ruleWords[tool.rule]}</p>
  {:else}
    <ToolRule {tool} onchange={change} />
  {/if}
{/snippet}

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
  {#if isRead}
    <Rows>
      {#each groups as { kind, title, tools } (kind)}
        {@const Icon = icons[kind]}
        <li class="flex items-baseline gap-3 py-2.5">
          <Icon aria-hidden="true" class="size-4 shrink-0 translate-y-0.5" />
          <div class="min-w-0 flex-1 gap-x-4 wrap-anywhere sm:flex sm:items-baseline">
            <h3 class="font-medium sm:w-20">{title}</h3>
            <ul class="grid min-w-0 flex-1 gap-1.5">
              {#each tools as tool (tool.name)}
                {@const { does, note } = tool}
                <li class="flex items-baseline justify-between gap-x-4">
                  <div class="min-w-0">
                    <p class="text-muted-foreground">{does}</p>
                    {#if note}<p class="text-xs text-muted-foreground">{note}</p>{/if}
                  </div>
                  {@render ruleOf(tool)}
                </li>
              {/each}
            </ul>
          </div>
        </li>
      {/each}
      {#each sources as { source, title, tools, problems } (source)}
        <SourceTools name={title} {tools} {problems} aside={ruleOf} />
      {/each}
      {#if groups.length + sources.length === 0}
        <li class="py-2.5 text-muted-foreground">No tools: it only writes back.</li>
      {/if}
    </Rows>
  {:else if hasFailed}
    <Failure why="Couldn't read its tools. Load the page again." class="py-2.5" />
  {:else}
    <div class="py-2.5"><Waiting isLate>Asking your connections what they give</Waiting></div>
  {/if}
</PageSection>
