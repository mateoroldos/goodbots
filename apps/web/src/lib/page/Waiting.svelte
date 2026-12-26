<script lang="ts">
  import type { Snippet } from "svelte";
  import { late } from "#lib/late.svelte.ts";
  import Working from "#lib/page/Working.svelte";
  import Elapsed from "#lib/time/Elapsed.svelte";

  interface Props {
    /** Whether it was waited for already, so the words come at once. */
    isLate?: boolean;
    /** What goodbots reads: "Reading its versions". */
    children: Snippet;
  }

  let { isLate = false, children }: Props = $props();

  const since = new Date().toISOString();
  const isSlow = late(() => true);
</script>

<!-- Stands where what is being read will show, and says so once that takes long. -->
<p role="status" class="text-sm text-muted-foreground">
  {#if isLate || isSlow.current}
    <Working class="mr-1 inline" />{@render children()}
    <!-- Read aloud, it would be every second. -->
    <span aria-hidden="true"><Elapsed {since} /></span>
  {/if}
</p>
