<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import type { Component, ComponentProps } from "svelte";
  import type { ConnectionRule } from "#lib/agents/tool-groups.ts";
  import { groupWords } from "#lib/agents/tool-groups.ts";
  import ToolRule from "#lib/agents/ToolRule.svelte";
  import ToolLines from "#lib/agents/ToolLines.svelte";
  import ProblemLine from "#lib/tools/ProblemLine.svelte";
  import type { ShownProblem } from "#lib/tools/shown-problem.ts";

  interface Props extends ComponentProps<typeof ToolLines> {
    /** "Memory", "Your tools", or a connection's name. */
    name: string;
    Icon: Component<{ class?: string; "aria-hidden"?: "true" }>;
    problems?: ReadonlyArray<ShownProblem>;
    /** The rule for all of them, when it is a connection. */
    all?: ConnectionRule | undefined;
  }

  let { name, Icon, tools, problems = [], all, onchange }: Props = $props();

  const id = $props.id();

  let isOpen = $state(false);

  /** How many have a line in the agent's file that says something else than the one for all of them. */
  const apart = $derived(
    all ? tools.filter(({ own }) => own !== undefined && own !== all.rule).length : 0,
  );
</script>

<!-- Tools an agent has, on one line that says how they stand. What is wrong is always in sight; each tool once you open it. -->
<li class="py-0.5">
  <div class="flex flex-wrap items-center gap-x-3">
    <div class="flex min-w-0 flex-[1_1_12rem] items-center gap-3">
      <Icon aria-hidden="true" class="size-4 shrink-0" />
      {#if tools.length > 0}
        <h3 class="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={id}
            class="-mx-2 flex min-h-9 w-[calc(100%+1rem)] cursor-pointer items-center gap-x-4 rounded-md px-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
            onclick={() => (isOpen = !isOpen)}
          >
            <span class="min-w-0 flex-1 gap-x-4 max-sm:py-1.5 sm:flex sm:items-baseline">
              <span class="block min-w-24 font-medium wrap-anywhere">{name}</span>
              <span class="block text-muted-foreground tabular-nums">{groupWords(tools)}</span>
            </span>
            <CaretDownIcon
              aria-hidden="true"
              class={["size-3 shrink-0 text-muted-foreground", isOpen && "rotate-180"]}
            />
          </button>
        </h3>
      {:else}
        <h3 class="flex min-h-9 items-center font-medium wrap-anywhere max-md:min-h-11">{name}</h3>
      {/if}
    </div>
    {#if all && tools.length > 0}<ToolRule tool={all} isForAll {onchange} />{/if}
  </div>

  {#if apart > 0}
    <p class="pb-2 pl-7 text-xs text-muted-foreground">
      {apart === 1
        ? "1 has a rule of its own, which wins."
        : `${apart} have rules of their own, which win.`}
    </p>
  {/if}

  {#if problems.length > 0}
    <ul class="grid gap-1.5 pt-1 pb-2 pl-7 text-xs wrap-anywhere text-muted-foreground">
      {#each problems as problem (`${problem.about} ${problem.why}`)}
        <li><ProblemLine {problem} isNamed={problem.about !== name} /></li>
      {/each}
    </ul>
  {/if}

  <div {id} class="pt-1 pb-3 pl-7" hidden={!isOpen}>
    {#if isOpen}
      {#if all?.note}<p class="pb-2 text-xs text-muted-foreground">{all.note}</p>{/if}
      {#if all?.asks}<p class="pb-2 text-xs text-muted-foreground">{all.asks}</p>{/if}
      <ToolLines {tools} {onchange} />
    {/if}
  </div>
</li>
