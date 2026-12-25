<script lang="ts">
  interface Props {
    why: string;
    fix: string | undefined;
  }

  let { why, fix }: Props = $props();

  const pieces = $derived((fix === undefined ? why : `${why} ${fix}`).split("`"));
</script>

<!-- What is between backticks is a file, a name or a command, to copy without them. -->
{#each pieces as piece, at (at)}
  {#if at % 2 === 1}<code class="font-mono text-foreground">{piece}</code>{:else}{piece}{/if}
{/each}
