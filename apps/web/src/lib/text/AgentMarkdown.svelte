<script lang="ts">
  import AgentText from "#lib/text/AgentText.svelte";
  import { directed, exact, readable } from "#lib/text/agent-text.ts";
  import type { Piece } from "#lib/text/markdown.ts";
  import { blocksOf, piecesOf, wordsOf } from "#lib/text/markdown.ts";

  /** Markdown an agent wrote. */
  let { text }: { text: string } = $props();

  /** How each piece looks. A heading is told by its weight, not its size. */
  const looks = new Map([
    ["heading_open", "font-medium"],
    ["strong_open", "font-medium"],
    ["bullet_list_open", "grid list-disc grid-cols-1 gap-1 pl-5 marker:text-muted-foreground"],
    [
      "ordered_list_open",
      "grid list-decimal grid-cols-1 gap-1 pl-6 marker:text-muted-foreground marker:tabular-nums",
    ],
    ["list_item_open", "*:not-first:mt-1"],
    ["blockquote_open", "grid grid-cols-1 gap-3 border-l-2 pl-3 text-muted-foreground"],
    ["th_open", "py-1.5 pr-4 text-start align-top font-normal text-muted-foreground"],
    ["td_open", "border-t py-1.5 pr-4 align-top"],
  ]);
</script>

{#snippet all(pieces: ReadonlyArray<Piece>)}
  {#each pieces as piece, index (index)}{@render one(piece)}{/each}
{/snippet}

{#snippet code(text: string)}<bdo dir="ltr">{exact(text)}</bdo>{/snippet}

{#snippet one(piece: Piece)}
  {#if piece.type === "text"}
    <AgentText text={readable(piece.text)} />
  {:else if piece.type === "code_inline"}
    <code class="font-mono text-[0.85em]">{@render code(piece.text)}</code>
  {:else if piece.tag === "code"}
    <pre
      class="rounded-md bg-muted px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap">{@render code(
        piece.text.trimEnd(),
      )}</pre>
  {:else if piece.tag === "br" || piece.tag === "hr"}
    <svelte:element this={piece.tag} />
  {:else if piece.tag === "a"}
    {@const href = String(piece.attributes["href"])}
    {@const { host, origin } = new URL(href)}
    <!-- eslint-disable svelte/no-navigation-without-resolve -->
    <a
      {href}
      title={href}
      target="_blank"
      rel="noopener noreferrer"
      class="rounded-sm wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      ><span class="underline underline-offset-3">{@render all(piece.inside)}</span
      ><!-- Its words can name another site than the one it goes to. -->{#if wordsOf(piece) !== href || !href.startsWith(origin)}&nbsp;<span
          class="font-sans text-xs wrap-anywhere whitespace-normal text-muted-foreground"
          >{host}</span
        >{/if}</a
    >
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  {:else if piece.tag === "table"}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      role="group"
      aria-label="Table"
      tabindex="0"
      class="overflow-x-auto rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <table class="w-full wrap-break-word tabular-nums">{@render all(piece.inside)}</table>
    </div>
  {:else if piece.tag === ""}
    {@render all(piece.inside)}
  {:else}
    <!-- The thread's title is the page's only first heading. -->
    <svelte:element
      this={piece.tag === "h1" ? "h2" : piece.tag}
      {...piece.attributes}
      dir={piece.isBlock ? directed(wordsOf(piece)).dir : undefined}
      class={[
        looks.get(piece.type),
        // A price or a date stays on one line: the table scrolls.
        (piece.tag === "th" || piece.tag === "td") &&
          wordsOf(piece).length < 16 &&
          "whitespace-nowrap",
      ]}>{@render all(piece.inside)}</svelte:element
    >
  {/if}
{/snippet}

<div class="grid grid-cols-1 gap-3 wrap-anywhere whitespace-pre-wrap">
  {#each blocksOf(text) as block, index (index)}{@render all(piecesOf(block))}{/each}
</div>
