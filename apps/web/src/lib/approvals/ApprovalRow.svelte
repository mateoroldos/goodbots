<script lang="ts">
  import Failure from "#lib/page/Failure.svelte";
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/tools/CallTitle.svelte";
  import { ignoreHeldKey, pressGuard } from "#lib/approvals/press.svelte.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { decisionWords } from "#lib/approvals/decision-words.ts";
  import { failureOf, isUndecided } from "#lib/approvals/standing.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";
  import { buttonVariants } from "@goodbots/ui/ui/button";
  import { offline } from "#lib/page/offline.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    approval: WaitingApproval;
    standing: Standing;
    /** The page is its project's own, so the row leaves the name out. */
    inProject?: boolean;
    onopen: () => void;
    onapprove: () => void;
  }

  const descriptionId = $props.id();

  let { approval, standing, inProject = false, onopen, onapprove }: Props = $props();

  const { call, row } = $derived(approval);
  const failure = $derived(failureOf(standing));
  const canDecide = $derived(isUndecided(standing));
  const isApproved = $derived(standing.kind === "decided" && standing.decision === "approved");

  let button = $state<HTMLElement | null>(null);

  const isMeant = pressGuard(
    () => approval,
    () => button,
  );

  let result = $state<HTMLElement>();

  let note = $state<HTMLElement>();

  // The button hides once there is nothing left to press, so the keyboard stays with what the row says instead.
  $effect(() => {
    if (!canDecide && document.activeElement === button) {
      (isApproved ? result : note)?.focus();
    }
  });

  function approve(event: MouseEvent) {
    if (standing.kind === "open" && !offline.current && isMeant(event)) {
      onapprove();
    }
  }
</script>

<!-- A line between two rows, inside the box they share. -->
<li
  class={[
    "group relative rounded-lg not-first:before:absolute not-first:before:inset-x-3 not-first:before:-top-px not-first:before:border-t not-first:before:border-brand/10",
    canDecide && "hover:bg-brand/4",
  ]}
>
  <div class="flex max-sm:flex-col">
    <!-- Everything but the approving button is one button, so Enter on a row only ever opens it. -->
    <button
      type="button"
      data-approval={approval.id}
      aria-haspopup="dialog"
      disabled={!canDecide}
      onclick={onopen}
      class={[
        "relative flex min-w-0 flex-1 flex-wrap items-start gap-x-3 rounded-lg px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        row.kind === "review" && "max-sm:pr-8",
      ]}
    >
      <span class="grid size-5 shrink-0 place-items-center">
        {#if approval.isOutside}
          <span
            aria-hidden="true"
            class={["size-1.5 rounded-full bg-brand", !canDecide && "invisible"]}
          ></span>
        {:else}
          <AgentFace
            agent={{ name: approval.who, face: approval.face }}
            class="size-5 rounded-md"
          />
        {/if}
      </span>
      <!-- Never cut: it wraps, and large text sends what follows it to a line below. What a row to open leaves out, it opens on.
           Its age stands with who asks, so no button moves it. -->
      <span id={descriptionId} class="min-w-[min(6rem,100%)] flex-1 wrap-anywhere">
        <span class={canDecide ? "font-medium" : undefined}><CallTitle {call} /></span>
        <span class="block text-muted-foreground"
          ><AgentText text={approval.who} />{#if approval.isOutside}, outside goodbots{/if}{#if approval.project && !inProject},
            <AgentText text={approval.project.title} />{/if}&nbsp;· <Age
            at={approval.askedAt}
          /></span
        >
        {#if row.kind === "review" && row.about}
          <span class="block"><AgentText text={row.about} /></span>
        {/if}
        {#if row.kind === "approve"}
          {#if row.on}
            <span class={["block", !canDecide && "text-muted-foreground"]}
              ><AgentText text={row.on} /></span
            >
          {/if}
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
              "block",
              row.isAddress ? "font-mono text-xs leading-5" : "font-serif text-base leading-snug",
              !canDecide && "text-muted-foreground",
            ]}
            >{#if row.was !== undefined}<span class="text-muted-foreground"
                ><AgentText text={row.was} /> <span aria-hidden="true">→</span><span class="sr-only"
                  >becomes</span
                ></span
              >{/if}
            <AgentText text={row.detail} /></span
          >
        {/if}
      </span>
      {#if row.kind === "review"}
        <!-- It looks like the button of a row to approve, and is part of the row's own. A phone has the row alone to press. -->
        <CaretRightIcon
          aria-hidden="true"
          class={[
            "absolute inset-y-0 right-3 my-auto size-3 text-muted-foreground sm:hidden",
            !canDecide && "invisible",
          ]}
        />
        <span class={["max-sm:hidden", !canDecide && "invisible"]}
          ><span class={[buttonVariants({ variant: "outline" }), "min-w-28 group-hover:bg-muted"]}
            >Review</span
          ></span
        >
      {/if}
    </button>

    {#if row.kind === "approve"}
      <!-- The button and its result share one cell, as wide and tall as the larger, so no row ever moves. -->
      <div
        class="grid shrink-0 *:col-start-1 *:row-start-1 content-start max-sm:grid-cols-1 max-sm:justify-items-start max-sm:pr-3 max-sm:pb-3 max-sm:pl-[min(2.75rem,14vw)] sm:py-2.5 sm:pr-3"
      >
        <WorkButton
          bind:ref={button}
          variant="outline"
          class={[
            "min-w-[min(7rem,100%)] sm:min-w-28 max-sm:h-auto max-sm:py-1.5 max-sm:whitespace-normal",
            !canDecide && "invisible",
          ]}
          aria-label="{call.approve}: {row.detail}"
          aria-describedby={descriptionId}
          isWorking={standing.kind === "deciding" && standing.decision === "approved"}
          isBlocked={standing.kind === "deciding" || offline.current}
          onkeydown={ignoreHeldKey}
          onclick={approve}>{call.approve}</WorkButton
        >
        <p
          bind:this={result}
          tabindex="-1"
          role="status"
          class={[
            "flex items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-success outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:-ml-1.5 sm:-mr-1.5 sm:justify-end",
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
    <div bind:this={note} tabindex="-1" class="px-3 pl-11 outline-none">
      <Failure why={failure} class="pb-2.5" />
    </div>
  {/if}
</li>
