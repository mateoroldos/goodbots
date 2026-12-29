<script lang="ts">
  import { offline } from "#lib/page/offline.svelte.ts";
</script>

<!-- The box is there while goodbots answers, taking no room, since a screen reader hears only what changes in a box it
     knows. -->
<div role="status" class="text-sm empty:sr-only">
  {#if offline.current}
    <p class="flex items-baseline gap-2.5">
      <span aria-hidden="true" class="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-foreground"
      ></span>
      <span class="min-w-0"
        ><span class="font-medium">Can’t reach goodbots.</span>
        <span class="text-muted-foreground"
          >This page may be out of date. You can answer what needs you once it’s back.</span
        ></span
      >
    </p>
  {/if}
</div>
