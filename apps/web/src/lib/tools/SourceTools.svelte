<script
  lang="ts"
  generics="T extends { readonly name: string; readonly description: string; readonly file?: string | undefined }"
>
  import PlugIcon from "phosphor-svelte/lib/PlugIcon";
  import type { Snippet } from "svelte";
  import ProblemLine from "#lib/tools/ProblemLine.svelte";
  import type { ShownProblem } from "#lib/tools/shown-problem.ts";

  interface Props {
    /** "Your tools", or a connection's name. */
    name: string;
    /** Each with its file, when it is one of yours. */
    tools: ReadonlyArray<T>;
    problems: ReadonlyArray<ShownProblem>;
    /** What a tool's line ends with, such as its rule. */
    aside?: Snippet<[T]>;
  }

  let { name, tools, problems, aside }: Props = $props();
</script>

<!-- One item of a list of what an agent, or goodbots, can use. -->
<li class="flex items-baseline gap-3 py-2.5">
  <PlugIcon aria-hidden="true" class="size-4 shrink-0 translate-y-0.5" />
  <div class="min-w-0 flex-1 gap-x-4 wrap-anywhere sm:flex sm:items-baseline">
    <h3 class="font-medium sm:w-20">{name}</h3>
    <div class="grid min-w-0 flex-1 gap-3">
      {#if tools.length > 0}
        <ul class="grid gap-1.5">
          {#each tools as tool (tool.name)}
            <li class="flex items-baseline justify-between gap-x-4">
              <div class="min-w-0">
                <p>{tool.name}</p>
                <p class="line-clamp-2 text-xs text-muted-foreground">{tool.description}</p>
                {#if tool.file}
                  <p class="font-mono text-xs text-muted-foreground">{tool.file}</p>
                {/if}
              </div>
              {@render aside?.(tool)}
            </li>
          {/each}
        </ul>
      {/if}
      {#if problems.length > 0}
        <div class="grid gap-1 text-xs">
          <h4 class="font-medium">To fix</h4>
          <ul class="grid gap-1.5 text-muted-foreground">
            {#each problems as problem (`${problem.about} ${problem.why}`)}
              <li><ProblemLine {problem} isNamed={true} /></li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  </div>
</li>
