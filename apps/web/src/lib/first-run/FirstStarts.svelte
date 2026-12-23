<script lang="ts">
  import { startThread } from "#lib/threads/threads.remote.ts";

  const starts = new Set([
    "Help me plan a trip",
    "Keep track of something I’m working on",
    "Draft a message I’ve been putting off",
  ]);

  const { text: words } = startThread.fields;

  /** Whether the box holds words of your own, which a start would replace. */
  const isWriting = $derived.by(() => {
    const written = (words.value() ?? "").trim();

    return written !== "" && !starts.has(written);
  });

  function start(text: string) {
    words.set(text);
    startThread.element?.querySelector("textarea")?.focus();
  }
</script>

<!-- First messages to begin from: each fills the box above, for you to finish and send. -->
{#if !isWriting}
  <section aria-labelledby="starts" class="grid grid-cols-1 gap-2">
    <h2 id="starts" class="text-xs font-medium text-muted-foreground">
      Or start with one of these
    </h2>
    <ul class="divide-y">
      {#each starts as text (text)}
        <li>
          <button
            type="button"
            class="w-full cursor-pointer rounded-sm py-3 text-left text-sm outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            onclick={() => start(text)}>{text}</button
          >
        </li>
      {/each}
    </ul>
  </section>
{/if}
