<script lang="ts">
  import { resolve } from "$app/paths";
  import type { HTMLAttributes } from "svelte/elements";
  import { IsMobile } from "@goodbots/ui/hooks/is-mobile.svelte.js";
  import { Button } from "@goodbots/ui/ui/button";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import ParamValue from "#lib/approvals/ParamValue.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    approval: Waiting;
    /** It was decided, but not here: there is nothing left to decide. */
    isGone: boolean;
    /** Its decision is on its way, so its buttons wait. */
    deciding: boolean;
    /** Why the last decision didn't go through. */
    failed: string | undefined;
    ondecide: (decision: "approved" | "denied") => void;
    /** What makes the title name the dialog around it. */
    titleProps?: HTMLAttributes<HTMLHeadingElement>;
  }

  let { approval, isGone, deciding, failed, ondecide, titleProps }: Props = $props();

  const isPhone = new IsMobile();

  const openedAt = performance.now();

  /**
   * A card can open under a pointer or a key already on its way down, as when you double-click what opened it. So a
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
    "h-auto min-h-11 min-w-0 flex-1 py-1.5 wrap-anywhere whitespace-normal md:min-h-9 aria-disabled:opacity-50";
</script>

<!-- In reach of the thumb on a phone, so last there; right after what it decides where there is room. -->
{#snippet decision()}
  <div class="sticky bottom-0 -mx-1 grid gap-2 bg-popover px-1 pt-3 pb-4 max-md:pb-6">
    {#if failed !== undefined}
      <p role="alert" class="wrap-anywhere text-destructive">{failed}</p>
    {/if}

    {#if !isGone}
      <div class="flex gap-2">
        <Button
          class={[button, "bg-brand text-brand-foreground hover:bg-brand/90"]}
          aria-disabled={deciding}
          onclick={() => press("approved")}>{approval.call.approve}</Button
        >
        <Button
          variant="outline"
          class={button}
          aria-disabled={deciding}
          onclick={() => press("denied")}>{approval.call.decline}</Button
        >
      </div>
    {:else if failed === undefined}
      <p role="status">This was decided somewhere else.</p>
    {/if}
  </div>
{/snippet}

<article class="grid grid-cols-1 gap-4 text-sm">
  <div class="grid gap-1">
    <h2
      {...titleProps}
      tabindex="-1"
      class="-mx-1.5 rounded-sm px-1.5 font-serif text-2xl leading-tight tracking-tight wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_bdo]:text-lg"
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

  {#if approval.why}
    <p class="wrap-anywhere text-muted-foreground"><AgentText text={approval.why} /></p>
  {:else if !approval.reason}
    <p class="wrap-anywhere text-muted-foreground">
      <AgentText text={approval.who} /> didn't say why.
    </p>
  {/if}

  {#if !isPhone.current}
    {@render decision()}
  {/if}

  <div class="grid justify-items-start gap-1 pb-4 text-muted-foreground">
    <details class="w-full">
      <summary class="w-fit cursor-pointer py-1 hover:text-foreground">Exact call</summary>
      <pre
        class="mt-1 rounded-lg bg-muted p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground"><bdo
          dir="ltr">{approval.exactCall}</bdo
        ></pre>
    </details>
    {#if approval.thread}
      <a
        href={resolve("/threads/[threadId]", { threadId: approval.thread.id })}
        class="py-1 wrap-anywhere underline-offset-4 hover:text-foreground hover:underline"
        >Open the thread, <AgentText text={approval.thread.title} /></a
      >
    {/if}
  </div>

  {#if isPhone.current}
    {@render decision()}
  {/if}
</article>
