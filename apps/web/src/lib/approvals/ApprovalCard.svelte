<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { Button } from "@goodbots/ui/ui/button";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import ParamValue from "#lib/approvals/ParamValue.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    approval: Waiting;
    /** Who asks and where, for a page that doesn't say it already. */
    header?: Snippet;
    /** Its decision is on its way, so its buttons wait. */
    deciding: boolean;
    ondecide: (decision: "approved" | "denied") => void;
    /** Runs on the title as the card opens, so the page can move focus there. */
    onopen?: Attachment<HTMLElement>;
  }

  let { approval, header, deciding, ondecide, onopen }: Props = $props();

  const titleId = $props.id();

  const openedAt = performance.now();

  /**
   * A card can open under a pointer or a key already on its way down, as when you double-click the one before it. So a
   * press counts only once the card has been there half a second, the longest a double-click takes.
   */
  function press(decision: "approved" | "denied") {
    if (!deciding && performance.now() - openedAt >= 500) {
      ondecide(decision);
    }
  }

  // The buttons wait with `aria-disabled`: `disabled` would drop the focus a failed decision needs to try again.
  // A name can be as long as a host's, so a label wraps instead of leaving the card.
  const button =
    "h-auto min-h-11 min-w-0 flex-1 py-1.5 wrap-anywhere whitespace-normal sm:min-h-8 sm:flex-initial aria-disabled:opacity-50";
</script>

<article
  aria-labelledby={titleId}
  class="grid grid-cols-1 gap-3 rounded-xl border bg-card p-4 text-sm shadow-xs"
>
  {@render header?.()}

  <div class="grid gap-0.5">
    <h2
      id={titleId}
      tabindex="-1"
      {@attach onopen}
      class="-mx-1.5 rounded-sm px-1.5 text-base font-medium wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <CallTitle call={approval.call} />
    </h2>
    {#if approval.call.on}
      <p class="wrap-anywhere text-muted-foreground"><AgentText text={approval.call.on} /></p>
    {/if}
  </div>

  {#if approval.call.words}
    <p
      class="rounded-lg bg-muted px-3.5 py-3 font-serif text-base leading-snug wrap-anywhere whitespace-pre-wrap"
    >
      <AgentText text={approval.call.words} />
    </p>
  {/if}

  {#if approval.call.rest.length > 0}
    <ParamValue value={{ kind: "fields", fields: approval.call.rest }} />
  {:else if approval.call.tool !== undefined}
    <p class="text-muted-foreground">No params</p>
  {/if}

  {#if approval.reason}
    <!-- Named as theirs: a reason can say anything, "Asks because…" included. -->
    <div class="grid gap-0.5">
      <p class="text-xs wrap-anywhere text-muted-foreground">
        <AgentText text={approval.who} /> says:
      </p>
      <p class="font-serif text-base leading-snug wrap-anywhere whitespace-pre-wrap">
        <AgentText text={approval.reason} />
      </p>
    </div>
  {/if}

  <div class="grid gap-1 text-xs text-muted-foreground">
    {#if approval.why}
      <p class="wrap-anywhere"><AgentText text={approval.why} /></p>
    {:else if !approval.reason}
      <p class="wrap-anywhere"><AgentText text={approval.who} /> didn't say why.</p>
    {/if}
    <details>
      <summary class="w-fit cursor-pointer py-1 hover:text-foreground">Exact call</summary>
      <pre
        class="mt-1 rounded-lg bg-muted p-3 font-mono wrap-anywhere whitespace-pre-wrap text-foreground"><bdo
          dir="ltr">{approval.exactCall}</bdo
        ></pre>
    </details>
  </div>

  <div class="flex gap-2">
    <Button
      class={[button, "bg-brand text-brand-foreground hover:bg-brand/90"]}
      aria-disabled={deciding}
      onclick={() => press("approved")}>{approval.call.approve}</Button
    >
    <Button
      variant="outline"
      class={[button, "sm:shrink-0"]}
      aria-disabled={deciding}
      onclick={() => press("denied")}>{approval.call.decline}</Button
    >
  </div>
</article>
