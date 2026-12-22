<script lang="ts">
  import { resolve } from "$app/paths";
  import { isHttpError } from "@sveltejs/kit";
  import HandIcon from "phosphor-svelte/lib/HandIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import ApprovalCard from "#lib/approvals/ApprovalCard.svelte";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import { decide, waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  // Live: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const waiting = $derived(await waitingOnYou());

  // The one you chose to review, else the oldest: first in line is the one open.
  let chosen = $state<string>();

  const open = $derived(waiting.find(({ id }) => id === chosen) ?? waiting[0]);
  const rest = $derived(waiting.filter(({ id }) => id !== open?.id));

  // The approval being decided: its buttons wait, so a second press can't land on the next one.
  let deciding = $state<string>();

  // Said under its own approval, which another may replace as the open one.
  let failed = $state<{ id: string; message: string }>();

  // Set by a decision or a review, so the card that opens takes focus then, and not on load.
  let refocus = false;

  function review(approvalId: string) {
    chosen = approvalId;
    refocus = true;
  }

  async function decideOpen(approvalId: string, decision: "approved" | "denied") {
    deciding = approvalId;
    refocus = true;
    failed = undefined;

    try {
      await decide({ approvalId, decision });
    } catch (error) {
      // This card stays, so whichever opens later isn't your doing.
      refocus = false;
      failed = {
        id: approvalId,
        message: isHttpError(error)
          ? error.body.message
          : "Couldn't reach goodbots. Decide again once you're back online.",
      };
    } finally {
      deciding = undefined;
    }
  }

  // With nothing left to open, the next to arrive isn't your doing.
  $effect(() => {
    if (waiting.length === 0) {
      refocus = false;
    }
  });

  /** Each approval opens as a new card with focus on its title, so a key still held can't decide it unseen. */
  function focusTitle(title: HTMLElement) {
    if (refocus) {
      refocus = false;
      title.focus();
    }
  }
</script>

{#if open}
  <section aria-label="Needs you" class="grid grid-cols-1 gap-1">
    {#key open.id}
      <!-- Level with the page's text: the card's own padding hangs outside the column. -->
      <div class="-mx-4">
        <ApprovalCard
          approval={open}
          deciding={deciding === open.id}
          ondecide={(decision) => decideOpen(open.id, decision)}
          onopen={focusTitle}
        >
          {#snippet header()}
            <header class="flex items-baseline gap-4 text-xs text-muted-foreground">
              <p class="min-w-0 flex-1 wrap-anywhere">
                <AgentText text={open.who} />{#if open.isOutside}, outside goodbots{/if}{#if open.thread},
                  in
                  <a
                    href={resolve("/threads/[threadId]", { threadId: open.thread.id })}
                    class="underline underline-offset-4 hover:text-foreground"
                    ><AgentText text={open.thread.title} /></a
                  >{/if}{#if open.project}&nbsp;·
                  <a
                    href={resolve("/projects/[projectId]", { projectId: open.project.id })}
                    class="underline underline-offset-4 hover:text-foreground"
                    ><AgentText text={open.project.title} /></a
                  >{/if}
              </p>
              <Age at={open.askedAt} />
            </header>
          {/snippet}
        </ApprovalCard>
      </div>
    {/key}

    {#if failed?.id === open.id}
      <p role="alert" class="text-sm text-destructive">{failed.message}</p>
    {/if}

    {#if rest.length > 0}
      <ul class="grid grid-cols-1">
        {#each rest as approval (approval.id)}
          <li class="flex items-center gap-2.5 py-1.5 text-sm">
            <HandIcon class="size-4 shrink-0 text-brand" aria-hidden="true" />
            <span class="flex-1 truncate"><CallTitle call={approval.call} /></span>
            {#if approval.project}
              <span class="hidden text-xs text-muted-foreground sm:inline"
                >{approval.project.title}</span
              >
            {/if}
            <Button
              variant="ghost"
              size="sm"
              class="-mr-2.5"
              aria-label="Review: {approval.call.title} {approval.call.tool ?? ''}"
              onclick={() => review(approval.id)}>Review</Button
            >
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
