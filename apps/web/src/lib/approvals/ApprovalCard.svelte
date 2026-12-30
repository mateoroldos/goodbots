<script lang="ts">
  import { resolve } from "$app/paths";
  import type { HTMLAttributes } from "svelte/elements";
  import { IsMobile } from "@goodbots/ui/hooks/is-mobile.svelte.js";
  import ApprovalDecision from "#lib/approvals/ApprovalDecision.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import CallTitle from "#lib/tools/CallTitle.svelte";
  import ParamValue from "#lib/tools/ParamValue.svelte";
  import type { Standing } from "#lib/approvals/standing.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";

  interface Props {
    approval: WaitingApproval;
    standing: Standing;
    ondecide: (decision: "approved" | "denied") => void;
    /** What makes the title name the dialog around it. */
    titleProps?: HTMLAttributes<HTMLHeadingElement>;
    /**
     * In its thread, where the agent's words stand above it and other cards beside it. Only the first has the filled
     * button, and `place` changes when it moves, so a press meant for another card doesn't decide this one.
     */
    inThread?: { readonly isFirst: boolean; readonly place: string };
  }

  let { approval, standing, ondecide, titleProps, inThread }: Props = $props();

  /** Where the memories `why` names are, and which one it is when there is one. */
  const memoryPage = $derived.by(() => {
    const { place, id } = approval.memories ?? {};
    const page = place === undefined ? resolve("/memory") : resolve("/memory/[place]", { place });

    return id === undefined ? page : `${page}#${id}`;
  });

  const titleId = $props.id();

  const isPhone = new IsMobile();
</script>

<article
  aria-labelledby={titleProps?.id ?? titleId}
  class={["grid grid-cols-1 text-sm", inThread ? "gap-3 max-md:text-[0.9375rem]" : "gap-4"]}
>
  <div class="grid gap-1">
    {#if inThread}
      <p class="flex items-center gap-2 text-xs font-medium text-brand">
        <span aria-hidden="true" class="size-1.5 rounded-full bg-current"></span>Waiting on you
      </p>
    {/if}
    <h2
      id={titleId}
      {...titleProps}
      tabindex="-1"
      class={[
        "-mx-1.5 rounded-sm px-1.5 wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        inThread
          ? "font-medium max-md:text-[1.0625rem]"
          : "font-serif text-2xl leading-tight tracking-tight [&_bdo]:text-lg",
      ]}
    >
      <CallTitle call={approval.call} />
    </h2>
    {#if approval.call.others?.inTitle}
      <p class="font-mono text-xs wrap-anywhere text-muted-foreground">
        <bdo dir="ltr">{approval.call.others.name}</bdo>
      </p>
    {/if}
    {#if approval.call.was?.on}
      <p class="wrap-anywhere text-muted-foreground">
        Was: <AgentText text={approval.call.was.on} />
      </p>
    {/if}
    {#if approval.call.on}
      <p class="wrap-anywhere text-muted-foreground">
        {approval.call.was?.on ? "Becomes: " : ""}<AgentText text={approval.call.on} />
      </p>
    {/if}
  </div>

  {#if approval.call.schedule !== undefined}
    <ParamValue
      value={{
        kind: "fields",
        fields: [{ label: "Schedule", value: { kind: "text", text: approval.call.schedule } }],
      }}
    />
  {/if}

  {#if approval.call.words}
    <div class="grid gap-0.5">
      {#if approval.call.was?.words}
        <p class="text-xs text-muted-foreground">Was</p>
        <p
          class="font-serif text-base leading-snug wrap-anywhere whitespace-pre-wrap text-muted-foreground"
        >
          <AgentText text={approval.call.was.words} />
        </p>
        <p class="mt-2 text-xs text-muted-foreground">Becomes</p>
      {/if}
      <p
        class={[
          "font-serif text-base leading-snug wrap-anywhere whitespace-pre-wrap",
          inThread && "max-md:text-lg",
        ]}
      >
        <AgentText text={approval.call.words} />
      </p>
    </div>
  {/if}

  {#if approval.call.rest.length > 0}
    <ParamValue value={{ kind: "fields", fields: approval.call.rest }} />
  {:else if approval.call.others}
    <p class="text-muted-foreground">No params</p>
  {/if}

  {#if approval.reason && !inThread}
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

  {#if approval.why && approval.isAfterOutside}
    <!-- Amber, as what outside text may be behind is everywhere. In its thread's box it reaches the borders. -->
    <div
      class={[
        "flex gap-2.5 bg-outside py-3 text-outside-foreground",
        inThread ? "-mx-4 px-4 max-md:-mx-4.5 max-md:px-4.5" : "rounded-lg px-3.5",
      ]}
    >
      <GlobeIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
      <div class="grid min-w-0 justify-items-start gap-1">
        <p class="wrap-anywhere"><AgentText text={approval.why} /></p>
        {#if approval.memories}
          {#if approval.memories.says !== undefined}
            <p class="font-serif text-base leading-snug wrap-anywhere text-foreground">
              “<AgentText text={approval.memories.says} />”
            </p>
          {/if}
          <!-- eslint-disable svelte/no-navigation-without-resolve -- `memoryPage` is resolved -->
          <a
            href={memoryPage}
            class="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-2"
            >{approval.memories.id === undefined ? "See the memories" : "See the memory"}</a
          >
          <!-- eslint-enable svelte/no-navigation-without-resolve -->
        {/if}
      </div>
    </div>
  {:else if approval.why}
    <p class="text-sm wrap-anywhere text-muted-foreground"><AgentText text={approval.why} /></p>
  {:else if !approval.reason && !inThread}
    <p class="wrap-anywhere text-muted-foreground">
      <AgentText text={approval.who} /> didn't say why.
    </p>
  {/if}

  <!-- Right after what it decides where there is room; in reach of the thumb on a phone, so last there. -->
  {#if !isPhone.current || inThread}
    <ApprovalDecision {approval} {standing} {ondecide} {inThread} />
  {/if}

  <div
    class={["grid justify-items-start gap-1 text-sm text-muted-foreground", !inThread && "pb-4"]}
  >
    {#if approval.thread && !inThread}
      <a
        href={resolve("/threads/[threadId]", { threadId: approval.thread.id })}
        class="py-1 wrap-anywhere underline-offset-4 hover:text-foreground hover:underline"
        >Open the thread, <AgentText text={approval.thread.title} /></a
      >
    {/if}
    <details class="w-full">
      <summary class="w-fit cursor-pointer py-1 max-md:py-3 hover:text-foreground"
        >Exact call</summary
      >
      <pre
        class="mt-1 rounded-lg bg-muted p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground"><bdo
          dir="ltr">{approval.exactCall}</bdo
        ></pre>
    </details>
  </div>

  {#if isPhone.current && !inThread}
    <ApprovalDecision {approval} {standing} {ondecide} {inThread} />
  {/if}
</article>
