<script lang="ts">
  interface Props {
    what: string;
    todo: string;
    /** The provider's words, when they help. */
    said?: string | undefined;
  }

  let { what, todo, said }: Props = $props();
</script>

<!-- Why no answer came, and what to do. -->
<p class="font-medium text-destructive wrap-anywhere">{what}</p>
<p>{todo}</p>
{#if said !== undefined}
  <p class="text-muted-foreground wrap-anywhere">{said}</p>
{/if}
