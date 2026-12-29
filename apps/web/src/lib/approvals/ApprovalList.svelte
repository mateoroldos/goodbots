<script lang="ts">
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import ApprovalRow from "#lib/approvals/ApprovalRow.svelte";
  import ApprovalSheet from "#lib/approvals/ApprovalSheet.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { Decisions } from "#lib/approvals/decisions.svelte.ts";
  import { isUndecided, placeUnder } from "#lib/approvals/standing.ts";

  interface Props {
    /** What waits here, kept current by who gives it. */
    waiting: ReadonlyArray<WaitingApproval>;
    /** The most that show before you ask for all of them. */
    most?: number;
    /** They all wait in the project the page is about. */
    inProject?: boolean;
    /** The id of the heading that names the list. */
    labelledby: string;
    /** The heading, when it is there only with the list. */
    heading?: Snippet;
    /** What shows in the list's place while it has no row. */
    empty?: Snippet;
    /** Takes the focus once you decided one in the sheet, and whether it was the last here. */
    onleave: (isLast: boolean) => void;
  }

  let { waiting, most, inProject = false, labelledby, heading, empty, onleave }: Props = $props();

  let opened = $state.raw<WaitingApproval>();
  let lastShown: WaitingApproval | undefined;

  // The approval in the sheet, as it stands: what it would replace can change while you read. Once it waits no more it
  // stays as it last was, to read while another tab decides it.
  const shown = $derived.by(() => {
    const id = opened?.id;

    lastShown = waiting.find((one) => one.id === id) ?? (lastShown?.id === id ? lastShown : opened);

    return lastShown;
  });

  let isOpen = $state(false);

  const decisions = new Decisions();

  // Those you approved from their row. Each keeps its place until you leave the page, as the next one moving up
  // would come under the pointer that approved it.
  let kept = $state.raw<ReadonlyArray<WaitingApproval>>([]);

  const isWaiting = (approvalId: string) => waiting.some(({ id }) => id === approvalId);

  const standing = (approvalId: string) => decisions.standing(approvalId, isWaiting(approvalId));

  // Oldest first, as they wait: an id holds when it was made.
  const rows = $derived(
    [...waiting, ...kept.filter(({ id }) => !isWaiting(id))].toSorted((one, other) =>
      one.id < other.id ? -1 : 1,
    ),
  );

  const undecided = $derived(rows.filter(({ id }) => isUndecided(standing(id))));

  let isAll = $state(false);

  // One you decide makes room for the next below it, so what waits never ends behind rows that are done.
  const last = $derived(isAll || most === undefined ? undefined : undecided[most - 1]);
  const shownRows = $derived(last === undefined ? rows : rows.filter(({ id }) => id <= last.id));

  let list = $state<HTMLElement>();

  function review(approval: WaitingApproval) {
    opened = approval;
    isOpen = true;
  }

  async function decideOn(approvalId: string, decision: "approved" | "denied") {
    const isTaken = await decisions.decide(approvalId, decision);

    // Another may be open by now, if you closed this one while its decision was on its way.
    if (isTaken && shown?.id === approvalId) {
      isOpen = false;
    }
  }

  function approveOnRow(approval: WaitingApproval) {
    kept = [...kept.filter(({ id }) => id !== approval.id), approval];
    void decideOn(approval.id, "approved");
  }

  function decideInSheet(approvalId: string, decision: "approved" | "denied") {
    // Its row leaves with the sheet, also when a press on the row failed before.
    kept = kept.filter(({ id }) => id !== approvalId);
    void decideOn(approvalId, decision);
  }

  const focusRow = (approvalId: string | undefined) => {
    const row = list?.querySelector<HTMLElement>(`[data-approval="${approvalId}"]`);

    row?.focus();

    return row !== undefined && row !== null;
  };

  /** The keyboard goes on from the first row that was hidden, as the button it pressed is gone. */
  async function showAll() {
    const next = rows[shownRows.length];

    isAll = true;
    await tick();
    focusRow(next?.id);
  }

  /** To the row it opened from, or to a heading above once it is decided: never on to the next approval. */
  function refocus() {
    // The list can still hold a row just decided, which takes no focus, and leaves with it when it is the last.
    const isDecided = shown !== undefined && standing(shown.id).kind === "decided";
    const isLast = rows.every(({ id }) => id === shown?.id);

    if (isDecided || !focusRow(shown?.id)) {
      onleave(isLast);
    }
  }
</script>

{#if rows.length > 0}
  <div class="grid grid-cols-1 rounded-xl bg-brand/7 p-2 text-sm dark:bg-brand/14">
    {@render heading?.()}
    <ul bind:this={list} aria-labelledby={labelledby} class="grid grid-cols-1 gap-px">
      {#each shownRows as approval, index (approval.id)}
        <ApprovalRow
          {approval}
          {inProject}
          place={placeUnder(
            shownRows.slice(0, index).map(({ id }) => ({ id, standing: standing(id) })),
          )}
          standing={standing(approval.id)}
          onopen={() => review(approval)}
          onapprove={() => approveOnRow(approval)}
        />
      {/each}
    </ul>
    {#if shownRows.length < rows.length}
      <Button
        variant="ghost"
        class="ml-4.75 min-h-11 justify-self-start px-2.5 text-muted-foreground hover:bg-brand/2 sm:min-h-8 dark:hover:bg-brand/2"
        onclick={showAll}>Show all {undecided.length}</Button
      >
    {/if}
  </div>
{:else}
  {@render empty?.()}
{/if}

{#if shown}
  {@const { id } = shown}
  <!-- A new sheet for each approval, so none starts with the last one's half second or scroll. -->
  {#key id}
    <ApprovalSheet
      approval={shown}
      open={isOpen}
      standing={standing(id)}
      ondecide={(decision) => decideInSheet(id, decision)}
      onclose={() => (isOpen = false)}
      onrefocus={refocus}
    />
  {/key}
{/if}
