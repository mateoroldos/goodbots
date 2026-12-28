<script lang="ts">
  import { action } from "#lib/action.svelte.ts";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { checkMemory, forgetMemory, unforgetMemory } from "#lib/memory/memory.remote.ts";
  import CorrectButton from "#lib/outside/CorrectButton.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";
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

  const changing = action(async () => {
    if (isForgotten) {
      await unforgetMemory(memory.id);
      onunforget?.();
    } else {
      onforget?.();
      await forgetMemory(memory.id);
    }
  });
</script>

<li
  id={memory.id}
  tabindex="-1"
  class="focus:bg-muted flex flex-wrap items-baseline gap-x-3 rounded-sm py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <!-- What stands beside the words goes under them before they get narrow. -->
  <div class="min-w-0 flex-1 gap-x-4 sm:min-w-72 gap-y-0.5 max-sm:grid sm:flex sm:items-baseline">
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
          >,&nbsp;{/if}<AgentText text={memory.who} />, <Age at={memory.at} /><span role="status"
          >{memory.isChecked ? ", checked by you" : ""}</span
        >
      {/if}
    </p>
  </div>
  {#if !isForgotten && memory.outside}
    <!-- On a phone it has a line of its own. Elsewhere it is part of the row, so a failure takes a whole line. -->
    <div
      class="contents max-sm:order-last max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:items-center max-sm:gap-x-3"
    >
      {#if !memory.isChecked}<OutsideBadge outside={memory.outside} />{/if}
      <CorrectButton
        text={memory.text}
        isChecked={memory.isChecked}
        onpress={async (isCorrect) => {
          await checkMemory({ memoryId: memory.id, isCorrect });
        }}
      />
    </div>
  {/if}
  <!-- One button for both, so the keyboard stays on it. -->
  <WorkButton
    variant="ghost"
    size="sm"
    class="-mr-2.5 ml-auto w-16 text-muted-foreground max-sm:h-11 max-sm:self-center"
    aria-label="{isForgotten ? 'Undo, remember' : 'Forget'}: {memory.text}"
    isWorking={changing.isWorking}
    onclick={changing.run}>{isForgotten ? "Undo" : "Forget"}</WorkButton
  >
  {#if changing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{changing.failure}</p>
  {/if}
</li>
