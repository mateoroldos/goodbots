<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import { ignoreHeldKey, isMeant } from "#lib/approvals/press.ts";
  import type { Progress } from "#lib/approvals/progress.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    approval: Waiting;
    /** The first that still waits, when its button is the page's one filled button. */
    isFirst: boolean;
    /** Changes when the row moves, so a press meant for another row doesn't approve this one. */
    place: string;
    progress: Progress | undefined;
    /** Why your last decision didn't go through. */
    failure: string | undefined;
    /** You can decide it, or your decision is on its way. */
    canDecide: boolean;
    onopen: () => void;
    onapprove: () => void;
  }

  const besideId = $props.id();

  let { approval, isFirst, place, progress, failure, canDecide, onopen, onapprove }: Props =
    $props();

  const { call } = $derived(approval);
  const { about, beside, quick } = $derived(approval.row);
  const isApproved = $derived(progress?.kind === "decided" && progress.decision === "approved");

  let since = performance.now();

  $effect(() => {
    void place;
    since = performance.now();
  });

  let button = $state<HTMLElement | null>(null);
  let result = $state<HTMLElement>();

  let note = $state<HTMLElement>();

  // The button hides once there is nothing left to press, so the keyboard stays with what the row says instead.
  $effect(() => {
    if (!canDecide && document.activeElement === button) {
      (isApproved ? result : note)?.focus();
    }
  });

  function approve() {
    if (progress?.kind !== "deciding" && isMeant(since)) {
      onapprove();
    }
  }
</script>

<!-- The row has one surface, whichever of its two buttons the pointer is on. -->
<li
  class={[
    "group rounded-lg",
    isFirst ? "bg-brand/7 hover:bg-brand/12" : canDecide && "hover:bg-muted",
  ]}
>
  <div class="flex items-start">
    <!-- Everything but the approving button is one button, so Enter on a row only ever opens it. -->
    <button
      type="button"
      data-approval={approval.id}
      aria-haspopup="dialog"
      disabled={!canDecide}
      onclick={onopen}
      class="flex min-w-0 flex-1 items-baseline gap-3 rounded-lg px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span
        aria-hidden="true"
        class={[
          "size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-brand",
          !canDecide && "invisible",
        ]}
      ></span>
      <span class={["min-w-0 flex-1 wrap-anywhere max-sm:grid", !quick && "sm:truncate"]}>
        <span class={canDecide ? "font-medium" : undefined}><CallTitle {call} /></span>
        {#if about}<span><AgentText text={about} /></span>{/if}
        <!-- An age keeps one width, so a row never grows or shrinks as it ticks. -->
        <span class="text-muted-foreground max-sm:order-last"
          ><span id={besideId}
            >{#if beside.on}<AgentText text={beside.on} /> ·&nbsp;{/if}{#if beside.project}<span
                class="text-foreground"><AgentText text={beside.project} /></span
              >,&nbsp;{/if}<AgentText text={beside.who} /></span
          ><span class="ml-1.5 inline-block w-8 text-xs sm:hidden"
            ><Age at={approval.askedAt} /></span
          ></span
        >
        {#if quick}
          <span
            class={[
              "mt-0.5 block",
              quick.isAddress ? "font-mono text-xs leading-5" : "font-serif text-base leading-snug",
              !canDecide && "text-muted-foreground",
            ]}><AgentText text={quick.detail} /></span
          >
        {/if}
      </span>
      <span class="w-8 shrink-0 text-right text-xs text-muted-foreground max-sm:hidden"
        ><Age at={approval.askedAt} /></span
      >
      {#if !quick}
        <span
          class="text-right font-medium text-muted-foreground group-hover:text-foreground sm:w-21"
          >Review</span
        >
      {/if}
    </button>

    {#if quick}
      <!-- The button and its result share one cell, as wide and tall as the larger, so no row ever moves. -->
      <div class="grid shrink-0 py-1.5 pr-3 *:col-start-1 *:row-start-1">
        <Button
          bind:ref={button}
          variant={isFirst ? "default" : "outline"}
          class={[
            "min-h-11 min-w-21 sm:min-h-7 sm:text-xs aria-disabled:opacity-50",
            !canDecide && "invisible",
          ]}
          aria-label="{call.approve}: {quick.detail}"
          aria-describedby={besideId}
          aria-disabled={progress?.kind === "deciding"}
          onkeydown={ignoreHeldKey}
          onclick={approve}>{call.approve}</Button
        >
        <p
          bind:this={result}
          tabindex="-1"
          role="status"
          class={[
            "flex items-center -mr-1.5 justify-end gap-1.5 rounded-lg px-1.5 text-xs font-medium text-success outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            !isApproved && "invisible",
          ]}
        >
          {#if isApproved}<CheckIcon aria-hidden="true" class="size-3.5" />Approved{/if}
        </p>
      </div>
    {/if}
  </div>

  {#if failure !== undefined}
    <p
      bind:this={note}
      tabindex="-1"
      role="alert"
      class="outline-none px-3 pb-2.5 pl-7.5 text-destructive"
    >
      {failure}
    </p>
  {/if}
</li>
