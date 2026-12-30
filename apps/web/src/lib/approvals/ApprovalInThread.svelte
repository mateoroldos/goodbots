<script lang="ts">
  import { tick, untrack } from "svelte";
  import ApprovalCard from "#lib/approvals/ApprovalCard.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { decisionWords } from "#lib/approvals/decision-words.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { isUndecided } from "#lib/approvals/standing.ts";
  import type { CallLine as Call } from "#lib/tools/call-view.ts";
  import CallLine from "#lib/tools/CallLine.svelte";

  interface Props {
    call: Call;
    /** The approval as it waits on you, or as it last did. */
    approval: WaitingApproval | undefined;
    standing: Standing | undefined;
    /** The first that still waits, when its button is the page's one filled button. */
    isFirst: boolean;
    /** Changes when the card moves, so a press meant for another card doesn't decide this one. */
    place: string;
    /** No other call waits here. */
    isLast: boolean;
    ondecide: (decision: "approved" | "denied") => void;
  }

  let { call, approval, standing, isFirst, place, isLast, ondecide }: Props = $props();

  const says = $derived.by(() => {
    if (standing?.kind === "decided") {
      return `${decisionWords[standing.decision]}:`;
    }

    // One decided before you came to this page never showed its card here, and one you tried to decide may be yours.
    return standing?.kind === "gone" && !standing.hasFailed
      ? "Decided somewhere else:"
      : "Decided:";
  });

  const isOpen = $derived(standing !== undefined && isUndecided(standing));

  let card = $state<HTMLElement>();
  let line = $state<HTMLElement>();

  let isShown = $state(untrack(() => isOpen));

  // The card goes one step after its decision, its buttons still there, to see whether the keyboard stood on it. The
  // keyboard then stays with what the line says, one Tab before the next card. The last line goes too as the turn goes
  // on, so there it stays with the reply. Never the box: a second Enter would send what you were writing.
  $effect(() => {
    const hadFocus = !isOpen && untrack(() => card?.contains(document.activeElement));
    const reply = untrack(() => (isLast ? card?.closest<HTMLElement>("[data-reply]") : undefined));

    isShown = isOpen;

    if (hadFocus) {
      void tick().then(() => (reply ?? line)?.focus({ preventScroll: true }));
    }
  });
</script>

{#if approval && standing && isShown}
  <div bind:this={card} class="rounded-xl border bg-background p-4 shadow-xs max-md:p-4.5">
    <ApprovalCard
      {approval}
      standing={isOpen ? standing : { kind: "deciding", decision: undefined }}
      {ondecide}
      inThread={{ isFirst, place }}
    />
  </div>
{:else}
  <p
    bind:this={line}
    tabindex="-1"
    role="status"
    class="rounded-sm wrap-anywhere text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {says}
    <CallLine {call} />
  </p>
{/if}
