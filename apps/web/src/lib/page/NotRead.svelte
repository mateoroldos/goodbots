<script lang="ts">
  import type { Snippet } from "svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    /** The queries it is read with. */
    queries: () => ReadonlyArray<{ refresh: () => Promise<void> }>;
    /** Called once it was read, to show it. */
    onread: () => void;
    /** What goodbots couldn't read: "Couldn't read this call." */
    children: Snippet;
  }

  let { queries, onread, children }: Props = $props();

  let isReading = $state(false);

  async function again() {
    isReading = true;

    try {
      // Kit keeps a read that failed until it is refreshed.
      await Promise.all(queries().map((query) => query.refresh()));
      onread();
    } catch {
      // What is said already still holds.
    } finally {
      isReading = false;
    }
  }
</script>

<!-- Stands where something would show that couldn't be read, so the rest of the page stays. -->
<div class="grid justify-items-start gap-2 text-sm">
  <p role="alert" class="text-destructive">{@render children()}</p>
  <WorkButton variant="outline" size="sm" class="max-sm:h-11" isWorking={isReading} onclick={again}
    >Try again</WorkButton
  >
</div>
