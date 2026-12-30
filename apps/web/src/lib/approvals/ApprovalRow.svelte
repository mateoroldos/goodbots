<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/tools/CallTitle.svelte";
  import { ignoreHeldKey, pressGuard } from "#lib/approvals/press.svelte.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { decisionWords } from "#lib/approvals/decision-words.ts";
  import { failureOf, isUndecided } from "#lib/approvals/standing.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    approval: WaitingApproval;
    /** The first that still waits, when its button is the page's one filled button. */
    isFirst: boolean;
    /** Changes when the row moves, so a press meant for another row doesn't approve this one. */
    place: string;
    standing: Standing;
    /** The page is its project's own, so the row leaves the name out. */
    inProject?: boolean;
    onopen: () => void;
    onapprove: () => void;
  }

  const descriptionId = $props.id();

  let {
    approval,
    isFirst,
    place,
    standing,
    inProject = false,
    onopen,
    onapprove,
  }: Props = $props();

  const { call, row } = $derived(approval);
  const failure = $derived(failureOf(standing));
  const canDecide = $derived(isUndecided(standing));
  const isApproved = $derived(standing.kind === "decided" && standing.decision === "approved");

  const isMeant = pressGuard(() => place);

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
    if (standing.kind === "open" && isMeant()) {
      onapprove();
    }
  }
</script>

<!-- The row has one surface, whichever of its two buttons the pointer is on. -->
<li
  class={[
    "group relative rounded-lg",
    // A line as wide as the text, under each row but the last and the tinted one.
    isFirst
      ? "bg-brand/7 hover:bg-brand/12"
      : [
          "not-last:after:absolute not-last:after:inset-x-3 not-last:after:bottom-0 not-last:after:border-b not-last:after:border-border",
          canDecide && "hover:bg-muted",
        ],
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
      <span
        id={descriptionId}
        class={["min-w-0 flex-1 wrap-anywhere max-sm:grid", row.kind === "review" && "sm:truncate"]}
      >
        <span class={canDecide ? "font-medium" : undefined}><CallTitle {call} /></span>
        {#if row.kind === "review" && row.about}<span><AgentText text={row.about} /></span>{/if}
        <!-- An age keeps one width, so a row never grows or shrinks as it ticks. -->
        <span class="text-muted-foreground max-sm:order-last"
          ><span
            >{#if row.kind === "approve" && row.on}<AgentText text={row.on} /> ·&nbsp;{/if}{#if approval.project && !inProject}<span
                class="text-foreground"><AgentText text={approval.project.title} /></span
              >,&nbsp;{/if}<AgentText text={approval.who} />{#if approval.isOutside}, outside
              goodbots{/if}</span
          ><span class="ml-1.5 inline-block w-8 text-xs sm:hidden"
            ><Age at={approval.askedAt} /></span
          ></span
        >
        {#if row.kind === "approve"}
          {#if row.schedule !== undefined}
            <!-- Its agent's words, on a line that says so: they could say when it runs, or what it was. -->
            <span
              class={[
                "block font-serif text-base leading-snug",
                !canDecide && "text-muted-foreground",
              ]}
              ><span class="mr-1.5 font-sans text-sm text-muted-foreground">Schedule</span
              ><AgentText text={row.schedule} /></span
            >
          {/if}
          <span
            class={[
              "mt-0.5 block",
              row.isAddress ? "font-mono text-xs leading-5" : "font-serif text-base leading-snug",
              !canDecide && "text-muted-foreground",
            ]}><AgentText text={row.detail} /></span
          >
        {/if}
      </span>
      <span class="w-8 shrink-0 text-right text-xs text-muted-foreground max-sm:hidden"
        ><Age at={approval.askedAt} /></span
      >
      {#if row.kind === "review"}
        <span
          class="text-right font-medium text-muted-foreground group-hover:text-foreground sm:w-21"
          >Review</span
        >
      {/if}
    </button>

    {#if row.kind === "approve"}
      <!-- The button and its result share one cell, as wide and tall as the larger, so no row ever moves. -->
      <div class="grid shrink-0 py-1.5 pr-3 *:col-start-1 *:row-start-1">
        <WorkButton
          bind:ref={button}
          variant={isFirst ? "default" : "outline"}
          class={["min-h-11 min-w-21 sm:min-h-7 sm:text-xs", !canDecide && "invisible"]}
          aria-label="{call.approve}: {row.detail}"
          aria-describedby={descriptionId}
          isWorking={standing.kind === "deciding" && standing.decision === "approved"}
          isBlocked={standing.kind === "deciding"}
          onkeydown={ignoreHeldKey}
          onclick={approve}>{call.approve}</WorkButton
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
          {#if isApproved}<CheckIcon
              aria-hidden="true"
              class="size-3.5"
            />{decisionWords.approved}{/if}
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
