<script lang="ts">
  import { versionDiff } from "#lib/agents/agents.remote.ts";

  let { agentId, versionId }: { agentId: string; versionId: string } = $props();

  const parts = $derived(await versionDiff({ agentId, versionId }));
</script>

<!-- What the version changed against the one before it: each changed part of the file, by words. -->
<div class="mt-3 grid gap-3 rounded-lg bg-muted px-3.5 py-3 font-serif text-base">
  {#each parts ?? [] as lines, index (index)}
    <div
      class="min-w-0 border-t pt-3 wrap-anywhere whitespace-pre-wrap first:border-t-0 first:pt-0"
    >
      {#each lines as line, row (row)}
        <div class="min-h-[1lh] first:empty:hidden last:empty:hidden">
          {#each line as change, run (run)}
            {#if change.kind === "added"}
              <ins class="bg-success/15 decoration-success/60"
                ><span class="sr-only">added: </span>{change.text}</ins
              >
            {:else if change.kind === "removed"}
              <del class="bg-destructive/15 text-muted-foreground"
                ><span class="sr-only">removed: </span>{change.text}</del
              >
            {:else}
              {change.text}
            {/if}
          {/each}
        </div>
      {/each}
    </div>
  {:else}
    <p class="text-muted-foreground">
      {parts
        ? "This version changed only spacing or line breaks."
        : "This version isn't in the history."}
    </p>
  {/each}
</div>
