<script lang="ts">
  import { directed } from "#lib/text/agent-text.ts";

  /** Text an agent wrote, made readable already. */
  let { text }: { text: string } = $props();

  const { dir, pieces } = $derived(directed(text));
</script>

<!-- On one line: the text keeps its spaces, so any here would show. -->
<!-- prettier-ignore -->
<span {dir}>{#each pieces as piece, index (index)}{#if piece.apart}<bdi>{piece.text}</bdi>{:else}{piece.text}{/if}{/each}</span>
