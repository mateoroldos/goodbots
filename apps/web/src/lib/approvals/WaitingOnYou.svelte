<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import ApprovalRow from "#lib/approvals/ApprovalRow.svelte";
  import ApprovalSheet from "#lib/approvals/ApprovalSheet.svelte";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import { decide, waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import type { Progress } from "#lib/approvals/progress.ts";
  import { canDecide, failureOf } from "#lib/approvals/progress.ts";

  interface Props {
    /** You are writing, so the page's one filled button is Send. */
    isWriting: boolean;
    /** The page's own headline, which takes the focus once nothing is left here. */
    headline: HTMLElement | undefined;
  }

  let { isWriting, headline }: Props = $props();

  // Kept current by the layout: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const waiting = $derived(await waitingOnYou());

  // The approval in the sheet, as you opened it: it stays there to read while another tab decides it.
  let shown = $state.raw<Waiting>();
  let isOpen = $state(false);

  let progress = $state.raw<Readonly<Record<string, Progress>>>({});

  // Those you approved from their row. Each keeps its place until you leave the page, as the next one moving up
  // would come under the pointer that approved it.
  let kept = $state.raw<ReadonlyArray<Waiting>>([]);

  const isWaiting = (approvalId: string) => waiting.some(({ id }) => id === approvalId);

  // Oldest first, as they wait: an id holds when it was made.
  const rows = $derived(
    [...waiting, ...kept.filter(({ id }) => !isWaiting(id))].toSorted((one, other) =>
      one.id < other.id ? -1 : 1,
    ),
  );

  const first = $derived(rows.find(({ id }) => canDecide(progress[id], isWaiting(id))));

  /** What sets a row's place: the rows above it, and the failures they say. */
  const placeOf = (index: number) =>
    rows
      .slice(0, index)
      .map(({ id }) => `${id}${progress[id]?.kind === "failed" ? "!" : ""}`)
      .join();

  let heading = $state<HTMLElement>();
  let list = $state<HTMLElement>();

  function review(approval: Waiting) {
    shown = approval;
    isOpen = true;
  }

  async function decideOn(approvalId: string, decision: "approved" | "denied") {
    progress = { ...progress, [approvalId]: { kind: "deciding" } };

    try {
      await decide({ approvalId, decision });

      progress = { ...progress, [approvalId]: { kind: "decided", decision } };

      // Another may be open by now, if you closed this one while its decision was on its way.
      if (shown?.id === approvalId) {
        isOpen = false;
      }
    } catch (error) {
      const message = isHttpError(error)
        ? error.body.message
        : "Couldn't reach goodbots. Decide again once you're back online.";

      progress = { ...progress, [approvalId]: { kind: "failed", message } };
    }
  }

  function approveOnRow(approval: Waiting) {
    kept = [...kept.filter(({ id }) => id !== approval.id), approval];
    void decideOn(approval.id, "approved");
  }

  function decideInSheet(approvalId: string, decision: "approved" | "denied") {
    // Its row leaves with the sheet, also when a press on the row failed before.
    kept = kept.filter(({ id }) => id !== approvalId);
    void decideOn(approvalId, decision);
  }

  /** To the row it opened from, or to the heading above once it is decided: never on to the next approval. */
  function refocus() {
    // The list can still hold a row just decided, which takes no focus, and leaves with it when it is the last.
    const isDecided = shown !== undefined && progress[shown.id]?.kind === "decided";
    const isLast = rows.every(({ id }) => id === shown?.id);

    const row = list?.querySelector<HTMLElement>(`[data-approval="${shown?.id}"]`);

    ((!isDecided && row) || (isLast ? headline : heading))?.focus();
  }
</script>

{#if rows.length > 0}
  <section aria-labelledby="needs-you" class="grid grid-cols-1 gap-1">
    <h2
      bind:this={heading}
      id="needs-you"
      tabindex="-1"
      class="justify-self-start rounded-sm text-xs font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {#if waiting.length === 0}
        Nothing else needs you
      {:else if waiting.length === 1}
        One thing needs you
      {:else}
        {waiting.length} things need you
      {/if}
    </h2>
    <!-- Level with the page's text: a row's own padding hangs outside the column. -->
    <ul bind:this={list} aria-labelledby="needs-you" class="-mx-3 grid grid-cols-1 text-sm">
      {#each rows as approval, index (approval.id)}
        <ApprovalRow
          {approval}
          isFirst={!isWriting && approval.id === first?.id}
          place={placeOf(index)}
          progress={progress[approval.id]}
          failure={failureOf(progress[approval.id], isWaiting(approval.id))}
          canDecide={canDecide(progress[approval.id], isWaiting(approval.id))}
          onopen={() => review(approval)}
          onapprove={() => approveOnRow(approval)}
        />
      {/each}
    </ul>
  </section>
{/if}

{#if shown}
  {@const { id } = shown}
  {@const state = progress[id]}
  {@const deciding = state?.kind === "deciding" || state?.kind === "decided"}
  <!-- A new sheet for each approval, so none starts with the last one's half second or scroll. -->
  {#key id}
    <ApprovalSheet
      approval={shown}
      open={isOpen}
      isGone={!deciding && !isWaiting(id)}
      {deciding}
      failed={failureOf(state, isWaiting(id))}
      ondecide={(decision) => decideInSheet(id, decision)}
      onclose={() => (isOpen = false)}
      onrefocus={refocus}
    />
  {/key}
{/if}
