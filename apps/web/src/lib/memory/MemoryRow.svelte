<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { attempt } from "#lib/attempt.ts";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { forgetMemory, unforgetMemory } from "#lib/memory/memory.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    memory: MemoryView;
    /** Whether it says where it belongs, for a list of more than one place. */
    showsPlace: boolean;
    /** It is forgotten, and can be brought back. */
    isForgotten: boolean;
    /** Runs before it is forgotten, for the list to keep its row. */
    onforget?: () => void;
    /** Runs once it is back, for a list its row leaves. */
    onunforget?: () => void;
  }

  let { memory, showsPlace, isForgotten, onforget, onunforget }: Props = $props();

  let isBusy = $state(false);
  let failure = $state<string>();

  async function press() {
    if (isBusy) {
      return;
    }

    isBusy = true;

    if (!isForgotten) {
      onforget?.();
    }

    failure = await attempt(async () => {
      if (isForgotten) {
        await unforgetMemory(memory.id);
        onunforget?.();
      } else {
        await forgetMemory(memory.id);
      }
    }, "Try again");

    isBusy = false;
  }
</script>

<li
  tabindex="-1"
  class="flex flex-wrap items-baseline gap-x-3 rounded-sm py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <div class="min-w-0 flex-1 gap-x-4 gap-y-0.5 max-sm:grid sm:flex sm:items-baseline">
    <p
      class={[
        "min-w-0 flex-1 font-serif text-base leading-snug wrap-anywhere",
        isForgotten && "text-muted-foreground line-through",
      ]}
    >
      <AgentText text={memory.text} />
    </p>
    <p class="text-xs wrap-anywhere text-muted-foreground sm:max-w-1/2 sm:text-right">
      <span role="status">{isForgotten ? "Forgotten" : ""}</span>
      {#if !isForgotten}
        {#if showsPlace}<span class="text-foreground"
            >{#if memory.project}<AgentText
                text={memory.project.title}
              />{:else}Everywhere{/if}</span
          >,&nbsp;{/if}<AgentText text={memory.who} />, <Age
          at={memory.at}
        />{#if memory.isAfterOutside}, after outside text{/if}
      {/if}
    </p>
  </div>
  <!-- One button for both, so the keyboard stays on it. -->
  <Button
    variant="ghost"
    size="sm"
    class="-mr-2.5 w-16 text-muted-foreground aria-disabled:opacity-50 max-sm:h-11 max-sm:self-center"
    aria-label="{isForgotten ? 'Undo, remember' : 'Forget'}: {memory.text}"
    aria-disabled={isBusy}
    onclick={press}>{isForgotten ? "Undo" : "Forget"}</Button
  >
  {#if failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{failure}</p>
  {/if}
</li>
