<script lang="ts">
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    memory: MemoryView;
    /** Whether it says where it belongs, for a list of more than one place. */
    showsPlace: boolean;
  }

  let { memory, showsPlace }: Props = $props();
</script>

<li
  tabindex="-1"
  class="gap-x-4 gap-y-0.5 rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:grid sm:flex sm:items-baseline"
>
  <p class="min-w-0 flex-1 font-serif text-base leading-snug wrap-anywhere">
    <AgentText text={memory.text} />
  </p>
  <p class="text-xs wrap-anywhere text-muted-foreground sm:max-w-1/2 sm:text-right">
    {#if showsPlace}<span class="text-foreground"
        >{#if memory.project}<AgentText text={memory.project.title} />{:else}Everywhere{/if}</span
      >,&nbsp;{/if}<AgentText text={memory.who} />, <Age at={memory.at} />{#if memory.isFromWeb},
      from the web{/if}
  </p>
</li>
