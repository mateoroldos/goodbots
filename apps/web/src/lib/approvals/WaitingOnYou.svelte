<script lang="ts">
  import { resolve } from "$app/paths";
  import { isHttpError } from "@sveltejs/kit";
  import HandIcon from "phosphor-svelte/lib/HandIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { decide, waitingOnYou } from "#lib/approvals/approvals.remote.ts";

  // Live: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const waiting = $derived(await waitingOnYou());

  // The one you chose to review, else the oldest: first in line is the one open.
  let chosen = $state<string>();

  const open = $derived(waiting.find(({ id }) => id === chosen) ?? waiting[0]);
  const rest = $derived(waiting.filter(({ id }) => id !== open?.id));

  // The approval being decided: its buttons wait, so a second press can't land on the next one.
  let deciding = $state<string>();
  let failed = $state<string>();

  // Set by a decision, so the next card takes focus then, and not on load.
  let refocus = false;

  async function decideOpen(approvalId: string, decision: "approved" | "denied") {
    deciding = approvalId;
    refocus = true;
    failed = undefined;

    try {
      await decide({ approvalId, decision });
    } catch (error) {
      failed = isHttpError(error)
        ? error.body.message
        : "Couldn't reach goodbots. Decide again once you're back online.";
    } finally {
      deciding = undefined;
    }
  }

  /** Each approval opens as a new card with focus on its title, so a key still held can't decide it unseen. */
  function focusTitle(title: HTMLElement) {
    if (refocus) {
      refocus = false;
      title.focus();
    }
  }
</script>

{#if open}
  <section aria-label="Waiting on you" class="grid grid-cols-1 gap-1">
    {#key open.id}
      <article class="grid gap-3 rounded-xl bg-muted p-4">
        <header class="flex items-baseline gap-2.5">
          <HandIcon class="size-4 shrink-0 translate-y-0.5 text-brand" aria-hidden="true" />
          <h2
            tabindex="-1"
            {@attach focusTitle}
            class="min-w-0 flex-1 font-medium break-words outline-none"
          >
            {open.what}
          </h2>
          {#if open.project}
            <a
              href={resolve("/projects/[projectId]", { projectId: open.project.id })}
              class="text-xs text-muted-foreground hover:underline">{open.project.title}</a
            >
          {/if}
        </header>

        {#if open.reason}
          <p class="font-serif text-lg leading-snug text-pretty">{open.reason}</p>
        {/if}

        <!-- The exact call it runs, so you approve what happens, not a summary of it. -->
        <div class="grid gap-1 text-xs text-muted-foreground">
          <p>
            {#if open.thread}
              {open.who} asks in
              <a
                href={resolve("/threads/[threadId]", { threadId: open.thread.id })}
                class="underline underline-offset-4">{open.thread.title}</a
              >, to run <code>{open.name}</code> with:
            {:else}
              {open.who} asks to run <code>{open.name}</code> with:
            {/if}
          </p>
          <pre class="overflow-x-auto rounded-md bg-background p-3">{open.params}</pre>
          {#if open.why}
            <p>{open.why}</p>
          {/if}
        </div>

        <div class="flex gap-1">
          <Button
            class="bg-brand text-brand-foreground hover:bg-brand/90"
            disabled={deciding === open.id}
            onclick={() => decideOpen(open.id, "approved")}>{open.approve}</Button
          >
          <Button
            variant="ghost"
            disabled={deciding === open.id}
            onclick={() => decideOpen(open.id, "denied")}>Deny</Button
          >
        </div>
      </article>
    {/key}

    {#if failed !== undefined}
      <p role="alert" class="text-sm text-destructive">{failed}</p>
    {/if}

    {#if rest.length > 0}
      <ul class="grid grid-cols-1">
        {#each rest as approval (approval.id)}
          <li class="flex items-center gap-2.5 rounded-md px-4 py-1.5 text-sm">
            <HandIcon class="size-4 shrink-0 text-brand" aria-hidden="true" />
            <span class="flex-1 truncate">{approval.what}</span>
            {#if approval.project}
              <span class="hidden text-xs text-muted-foreground sm:inline"
                >{approval.project.title}</span
              >
            {/if}
            <Button variant="ghost" size="sm" onclick={() => (chosen = approval.id)}>Review</Button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
