<script lang="ts">
  import type { Rule } from "@goodbots/domain/rule";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import PlugIcon from "phosphor-svelte/lib/PlugIcon";
  import type { Snippet } from "svelte";
  import { ruleWords } from "#lib/agents/tool-groups.ts";
  import Working from "#lib/page/Working.svelte";
  import ProblemLine from "#lib/tools/ProblemLine.svelte";
  import type { ShownProblem } from "#lib/tools/shown-problem.ts";

  interface Props {
    /** For the page to give the button that opens it the focus. */
    id: string;
    /** "Your tools", or a connection's name. */
    name: string;
    /** The host it is at, or the command it runs. */
    address?: string | undefined;
    /** Whether you have it on. */
    isOn?: boolean | undefined;
    /** Whether goodbots is still trying to reach it. */
    isConnecting?: boolean | undefined;
    tools: ReadonlyArray<{
      readonly name: string;
      readonly description: string;
      readonly rule: Rule;
      /** Whether its source says it only reads. */
      readonly readOnly: boolean;
    }>;
    /** What goodbots left out for a limit of its own: nothing is broken, so you read it once it is open. */
    limits: ReadonlyArray<ShownProblem>;
    problems: ReadonlyArray<ShownProblem>;
    /** The one thing it needs of you, in place of how it stands. */
    button?: Snippet | undefined;
    /** What you can do about it, once it is open. */
    actions?: Snippet;
  }

  let {
    id,
    name,
    address,
    isOn = true,
    isConnecting = false,
    tools,
    limits,
    problems,
    button,
    actions,
  }: Props = $props();

  /** How many tools it shows before you ask for all of them. */
  const few = 10;

  let isOpen = $state(false);
  let isWhole = $state(false);

  const shown = $derived(isWhole ? tools : tools.slice(0, few));

  const says = $derived.by(() => {
    if (!isOn) {
      return "Off";
    }

    if (isConnecting) {
      return "Connecting";
    }

    if (tools.length === 0) {
      // A problem says why there are none.
      return problems.length === 0 ? "No tools" : "";
    }

    return tools.length === 1 ? "1 tool" : `${tools.length} tools`;
  });
</script>

<!-- What gives your agents tools, on one line. What is wrong is always in sight; the rest once you open it. -->
<li class="py-1">
  <div class="flex flex-wrap items-center gap-x-3">
    <PlugIcon aria-hidden="true" class="size-4 shrink-0" />
    <h2 class="min-w-0 flex-1">
      <button
        {id}
        type="button"
        aria-expanded={isOpen}
        aria-controls="{id}-open"
        class="-mx-2 flex min-h-9 w-[calc(100%+1rem)] cursor-pointer items-center gap-2.5 rounded-md px-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
        onclick={() => (isOpen = !isOpen)}
      >
        <span class="shrink-0 font-medium">{name}</span>
        {#if address}
          <span
            class={[
              "min-w-0 font-mono text-xs text-muted-foreground",
              isOpen ? "wrap-anywhere" : "truncate",
            ]}>{address}</span
          >
        {/if}
        <CaretDownIcon
          aria-hidden="true"
          class={["size-3 shrink-0 text-muted-foreground", isOpen && "rotate-180"]}
        />
        {#if !button}
          <span
            class="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums"
          >
            {#if isOn && isConnecting}<Working />{/if}
            {says}
          </span>
        {/if}
      </button>
    </h2>
    {@render button?.()}
  </div>

  {#if problems.length > 0}
    <ul class="grid gap-1.5 pt-1 pb-2 pl-7 text-xs wrap-anywhere text-muted-foreground">
      {#each problems as problem (`${problem.about} ${problem.why}`)}
        <li><ProblemLine {problem} isNamed={problem.about !== name} /></li>
      {/each}
    </ul>
  {/if}

  <div id="{id}-open" class="pt-1 pb-3 pl-7 text-xs" hidden={!isOpen}>
    {#if isOpen}
      {#each limits as problem (`${problem.about} ${problem.why}`)}
        <p class="pb-2 wrap-anywhere text-muted-foreground">
          <ProblemLine {problem} isNamed={false} />
        </p>
      {/each}
      <ul>
        {#each shown as tool (tool.name)}
          <li class="flex items-baseline gap-3 py-1">
            <span class="max-w-3/5 truncate">{tool.name}</span>
            <span class="min-w-0 flex-1 truncate text-muted-foreground">{tool.description}</span>
            <span class="shrink-0 text-muted-foreground max-sm:max-w-28 max-sm:text-right">
              <!-- Your line for the whole connection doesn't stop these, so you see whose word it is. -->
              {#if tool.readOnly}Says it only reads ·{/if}
              {ruleWords[tool.rule]}
            </span>
          </li>
        {:else}
          <li class="py-1 text-muted-foreground">It gives your agents no tools now.</li>
        {/each}
      </ul>
      {#if tools.length > few}
        <button
          type="button"
          aria-expanded={isWhole}
          class="mt-1 w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
          onclick={() => (isWhole = !isWhole)}
          >{isWhole ? "Show less" : `Show all ${tools.length}`}</button
        >
      {/if}
      {@render actions?.()}
    {/if}
  </div>
</li>
