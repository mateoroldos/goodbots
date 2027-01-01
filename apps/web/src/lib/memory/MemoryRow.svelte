<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import { tick } from "svelte";
  import { action } from "#lib/action.svelte.ts";
  import EditMemory from "#lib/memory/EditMemory.svelte";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { checkMemory, forgetMemory, unforgetMemory } from "#lib/memory/memory.remote.ts";
  import CorrectButton from "#lib/outside/CorrectButton.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    memory: MemoryView;
    /** Whether it says where it belongs, for a list of more than one place. */
    showsPlace?: boolean;
    /** It stands under the reply that saved it, which says who and when. */
    isInThread?: boolean;
    /** It is forgotten, and can be brought back. */
    isForgotten: boolean;
    /** Runs once it is back, for a list its row leaves. */
    onunforget?: () => void;
    /** Runs as you press any of it, for the list to keep its row. */
    onpress?: () => void;
  }

  let {
    memory,
    showsPlace = false,
    isInThread = false,
    isForgotten,
    onunforget,
    onpress,
  }: Props = $props();

  /** Outside text may be behind it, and you haven't said it is correct: it stands in amber. */
  const isMarked = $derived(memory.outside !== undefined && !memory.isChecked && !isForgotten);

  const changing = action(async () => {
    onpress?.();

    if (isForgotten) {
      await unforgetMemory(memory.id);
      onunforget?.();
    } else {
      await forgetMemory(memory.id);
    }
  });

  let isEditing = $state(false);

  let words = $state<HTMLElement>();
  let forget = $state<HTMLElement | null>(null);

  /** The form goes with the focus, so it goes on to `next`, if the row is still there. */
  async function close(next: () => HTMLElement | null | undefined) {
    isEditing = false;
    await tick();
    next()?.focus({ preventScroll: true });
  }

  const canEdit = $derived(!isInThread && !isForgotten);

  const reading = $derived([
    "max-w-prose font-serif leading-snug wrap-anywhere",
    isMarked ? "text-lg" : "text-base max-sm:text-lg",
  ]);
</script>

{#snippet meta()}
  {#if showsPlace}<span class="text-foreground"
      >{#if memory.project}<AgentText text={memory.project.title} />{:else}Everywhere{/if}</span
    >,&nbsp;{/if}<AgentText text={memory.who} />, <Age at={memory.at} />{#if memory.isChecked},
    checked by you{/if}
{/snippet}

<li
  id={memory.id}
  tabindex="-1"
  data-marked={isMarked ? "" : undefined}
  class={[
    "group/memory flex flex-wrap gap-x-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
    isMarked
      ? [
          "items-center gap-y-3 bg-outside px-4",
          // In its thread's box it reaches the borders, as in an approval's.
          isInThread
            ? "-mx-4 py-3 last:-mb-3"
            : "my-2 rounded-xl border border-outside-foreground/20 py-3.5",
        ]
      : [
          "items-baseline rounded-sm focus:bg-muted",
          isInThread ? "py-1" : "py-2 not-last:border-b has-[+[data-marked]]:border-b-0",
        ],
  ]}
>
  {#if isEditing}
    <EditMemory
      {memory}
      {isForgotten}
      onforget={() => {
        void close(() => forget);
        void changing.run();
      }}
      onclose={() => {
        // One that isn't back yet has no words to press: its row takes the focus, never Forget.
        void close(() => words ?? forget?.closest("li"));
      }}
    />
  {:else}
    {@render row()}
  {/if}
  {#if changing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive in-data-marked:text-foreground">
      {changing.failure}
    </p>
  {/if}
</li>

{#snippet row()}
  <div class={["grid min-w-0 flex-1 gap-1", (isMarked || !isInThread) && "max-sm:basis-full"]}>
    {#if canEdit}
      <button
        bind:this={words}
        type="button"
        title="Edit"
        class={[
          ...reading,
          "w-fit cursor-text rounded-sm text-left max-md:min-h-11 decoration-1 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
        ]}
        onclick={() => {
          onpress?.();
          isEditing = true;
        }}><AgentText text={memory.text} /></button
      >
    {:else}
      <p class={[...reading, isForgotten && "text-muted-foreground line-through"]}>
        <AgentText text={memory.text} />
      </p>
    {/if}
    {#if isMarked && memory.outside}
      <div
        class={[
          "flex flex-wrap items-center gap-x-3 text-xs text-outside-foreground",
          isInThread && "order-first",
        ]}
      >
        <!-- It opens in the row, where a tooltip would cover what it says or its buttons. -->
        <details class="group/why open:basis-full">
          <summary
            class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-6 [&::-webkit-details-marker]:hidden"
          >
            <GlobeIcon aria-hidden="true" class="size-3 shrink-0" /><span class="wrap-anywhere"
              >{memory.outside.label}</span
            ><CaretDownIcon aria-hidden="true" class="size-3 shrink-0 group-open/why:rotate-180" />
          </summary>
          <p class="max-w-prose py-1 text-sm">{memory.outside.why}</p>
        </details>
        {#if !isInThread}<p class="wrap-anywhere">{@render meta()}</p>{/if}
      </div>
    {/if}
  </div>
  {#if !isMarked}
    <p
      class={[
        "text-xs wrap-anywhere text-muted-foreground sm:max-w-1/2 sm:text-right",
        !isInThread && "max-sm:flex-1",
      ]}
    >
      <span role="status">{isForgotten ? "Forgotten" : ""}</span>
      {#if !isForgotten}
        {#if !isInThread}{@render meta()}{:else}<span role="status"
            >{memory.isChecked ? "Checked by you" : ""}</span
          >{/if}
      {/if}
    </p>
  {/if}
  <!-- They are part of the row, so a failure takes a whole line. On a phone the two of a marked one
       fill its width, or a line each with large text. -->
  <div class={["contents", isMarked && "max-sm:[&>button]:flex-[1_1_7rem]"]}>
    {#if !isForgotten && memory.outside}
      <CorrectButton
        text={memory.text}
        isChecked={memory.isChecked}
        onpress={async (isCorrect) => {
          onpress?.();
          await checkMemory({ memoryId: memory.id, isCorrect });
        }}
      />
    {/if}
    <!-- One button for both, so the keyboard stays on it. With a mouse it shows on the row you are on. -->
    <WorkButton
      variant="ghost"
      size="sm"
      bind:ref={forget}
      class={[
        "w-16",
        isMarked
          ? "text-outside-foreground hover:bg-outside-foreground/10 hover:text-outside-foreground"
          : "-mr-2.5 text-muted-foreground",
        // On a phone it is where you edit it, so a list there is only what it says.
        !isMarked && canEdit && "max-sm:hidden",
        !isMarked &&
          !isForgotten &&
          "[@media(hover:hover)]:not-focus-visible:not-group-hover/memory:opacity-0",
      ]}
      aria-label="{isForgotten ? 'Undo, remember' : 'Forget'}: {memory.text}"
      isWorking={changing.isWorking}
      onclick={changing.run}>{isForgotten ? "Undo" : "Forget"}</WorkButton
    >
  </div>
{/snippet}
