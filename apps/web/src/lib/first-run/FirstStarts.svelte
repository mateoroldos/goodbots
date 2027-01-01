<script lang="ts">
  import { startThread } from "#lib/threads/threads.remote.ts";
  import Rows from "#lib/page/Rows.svelte";
  import PageSection from "#lib/page/PageSection.svelte";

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
  <PageSection title="Or start with one of these">
    <Rows>
      {#each starts as text (text)}
        <li>
          <button
            type="button"
            class="w-full cursor-pointer rounded-sm py-2.5 text-left max-md:min-h-11 outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            onclick={() => start(text)}>{text}</button
          >
        </li>
      {/each}
    </Rows>
  </PageSection>
{/if}
