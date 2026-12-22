<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import ApprovalSheet from "#lib/approvals/ApprovalSheet.svelte";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import { decide, waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  // Live: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const waiting = $derived(await waitingOnYou());

  // The approval in the sheet, as you opened it: it stays there to read while another tab decides it.
  let shown = $state.raw<Waiting>();
  let isOpen = $state(false);

  // The approval whose decision is on its way, until its sheet closes.
  let deciding = $state<string>();

  // Said under its own approval, in the sheet or on its row.
  let failed = $state.raw<{ id: string; message: string }>();

  let headline = $state<HTMLElement>();
  let list = $state<HTMLElement>();

  function review(approval: Waiting) {
    shown = approval;
    isOpen = true;
  }

  async function decideShown(approvalId: string, decision: "approved" | "denied") {
    deciding = approvalId;
    failed = undefined;

    try {
      await decide({ approvalId, decision });

      // Another may be open by now, if you closed this one while its decision was on its way.
      if (shown?.id === approvalId) {
        isOpen = false;
      }
    } catch (error) {
      deciding = undefined;
      failed = {
        id: approvalId,
        message: isHttpError(error)
          ? error.body.message
          : "Couldn't reach goodbots. Decide again once you're back online.",
      };
    }
  }

  /** To the row it opened from, or to the headline once that row is gone: never on to the next approval. */
  function refocus() {
    const row = list?.querySelector<HTMLElement>(`[data-approval="${shown?.id}"]`);

    (row ?? headline)?.focus();
  }
</script>

<div class="grid grid-cols-1 gap-6">
  <hgroup class="grid gap-1.5">
    <h1
      bind:this={headline}
      tabindex="-1"
      class="font-serif text-3xl tracking-tight text-balance outline-none"
    >
      {#if waiting.length === 0}
        Nothing needs you.
      {:else if waiting.length === 1}
        One thing needs you.
      {:else}
        {waiting.length} things need you.
      {/if}
    </h1>
    <p class="text-muted-foreground">Everything else is moving on its own.</p>
  </hgroup>

  {#if waiting.length > 0}
    <!-- Level with the page's text: a row's own padding hangs outside the column. -->
    <ul bind:this={list} aria-label="Needs you" class="-mx-3 grid grid-cols-1 text-sm">
      {#each waiting as approval (approval.id)}
        <li class="group">
          <!-- One button for the whole row, so there is one stop for the keyboard. -->
          <button
            type="button"
            data-approval={approval.id}
            aria-haspopup="dialog"
            onclick={() => review(approval)}
            class="flex w-full items-baseline gap-3 rounded-lg px-3 py-2.5 text-left outline-none group-first:bg-brand/7 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span
              aria-hidden="true"
              class="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-brand"
            ></span>
            <span class="min-w-0 flex-1 truncate max-sm:grid">
              <span class="truncate font-medium"><CallTitle call={approval.call} /></span>
              <span class="truncate text-muted-foreground"
                ><AgentText text={approval.who} />{#if approval.isOutside}, outside goodbots{/if}{#if approval.project},
                  in <AgentText text={approval.project.title} />{/if}</span
              >
            </span>
            <span class="text-xs text-muted-foreground"><Age at={approval.askedAt} /></span>
            <span class="font-medium text-muted-foreground group-hover:text-foreground">Review</span
            >
          </button>
          {#if failed?.id === approval.id}
            <p role="alert" class="px-3 pb-2.5 pl-7.5 text-destructive">{failed.message}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

{#if shown}
  <!-- A new sheet for each approval, so none starts with the last one's half second or scroll. -->
  {#key shown.id}
    <ApprovalSheet
      approval={shown}
      open={isOpen}
      isGone={deciding !== shown.id && !waiting.some(({ id }) => id === shown?.id)}
      deciding={deciding === shown.id}
      failed={failed?.id === shown.id ? failed.message : undefined}
      ondecide={(decision) => decideShown(shown!.id, decision)}
      onclose={() => (isOpen = false)}
      onrefocus={refocus}
    />
  {/key}
{/if}
