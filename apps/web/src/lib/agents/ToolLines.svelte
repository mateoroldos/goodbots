<script lang="ts">
  import type { RuleChange } from "@goodbots/domain/rule";
  import { Input } from "@goodbots/ui/ui/input";
  import { untrack } from "svelte";
  import type { GroupedTool } from "#lib/agents/tool-groups.ts";
  import { ruleWords, setApartFirst } from "#lib/agents/tool-groups.ts";
  import ToolRule from "#lib/agents/ToolRule.svelte";

  interface Props {
    tools: ReadonlyArray<GroupedTool>;
    onchange: (change: RuleChange) => Promise<void>;
  }

  let { tools, onchange }: Props = $props();

  /** How many it shows before you ask for all of them. */
  const few = 10;

  // As it opened: a tool you set apart here keeps its place.
  const names = untrack(() => setApartFirst(tools).map(({ name }) => name));

  let words = $state("");
  let isWhole = $state(false);

  // One that came since goes last, so nothing you read moves.
  const sorted = $derived([
    ...names.flatMap((name) => tools.filter((tool) => tool.name === name)),
    ...tools.filter(({ name }) => !names.includes(name)),
  ]);

  const sought = $derived(words.trim().toLowerCase());

  const found = $derived(
    sorted.filter(({ name, does, description = "" }) =>
      `${name} ${does} ${description}`.toLowerCase().includes(sought),
    ),
  );

  const shown = $derived(isWhole || sought !== "" ? found : found.slice(0, few));
</script>

{#if tools.length > few}
  <Input
    type="search"
    aria-label="Find a tool"
    placeholder="Find a tool"
    class="mb-2"
    bind:value={words}
  />
{/if}
<ul class="grid grid-cols-1 gap-1">
  {#each shown as tool (tool.name)}
    <li class="group/tool flex min-h-7 flex-wrap items-center gap-x-4">
      <div class="min-w-0 flex-[1_1_8rem] wrap-anywhere">
        <p>{tool.does}</p>
        {#if tool.description}
          <p class="line-clamp-2 text-xs text-muted-foreground">{tool.description}</p>
        {/if}
        {#if tool.file}
          <p class="font-mono text-xs text-muted-foreground">{tool.file}</p>
        {/if}
        {#if tool.note}<p class="text-xs text-muted-foreground">{tool.note}</p>{/if}
      </div>
      {#if tool.isFixed}
        <p class="ml-auto text-muted-foreground">{ruleWords[tool.rule]}</p>
      {:else}
        <ToolRule {tool} {onchange} />
      {/if}
    </li>
  {:else}
    <li class="text-muted-foreground">No tool has “{words.trim()}”</li>
  {/each}
</ul>
{#if sought === "" && tools.length > few}
  <button
    type="button"
    aria-expanded={isWhole}
    class="mt-2 w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
    onclick={() => (isWhole = !isWhole)}
    >{isWhole ? "Show less" : `Show all ${tools.length}`}</button
  >
{/if}
