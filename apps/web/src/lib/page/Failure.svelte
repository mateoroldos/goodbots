<script lang="ts">
  import type { ClassValue } from "svelte/elements";
  import { isUnreached } from "#lib/attempt.ts";
  import { onBack } from "#lib/page/offline.svelte.ts";
  import ProblemText from "#lib/tools/ProblemText.svelte";

  interface Props {
    /** Why the last try failed. Set it to `undefined` as the next one starts, or the same words again are not read out. */
    why?: string | undefined;
    /** What is wrong with what you wrote. */
    issues?: ReadonlyArray<{ readonly message: string }> | undefined;
    /** For a field's `aria-describedby`. */
    id?: string;
    class?: ClassValue;
  }

  let { why, issues = [], id, class: className }: Props = $props();

  /** Whether goodbots was away and is back: that it can't be reached is out of date then. */
  let isPast = $state(false);

  onBack(() => (isPast = why !== undefined && isUnreached(why)));

  /** The same words again, as when the list it stands in is read again, are the same failure. */
  const said = $derived(why);

  // Another failure is a new one, also when nothing cleared the last.
  $effect.pre(() => {
    void said;
    isPast = false;
  });

  const found = $derived([
    ...new Set([
      ...issues.map(({ message }) => message),
      ...(why === undefined || isPast ? [] : [why]),
    ]),
  ]);
</script>

<!-- What failed, beside what you pressed or wrote. Nothing shows until something does. -->
{#if found.length > 0}
  <div
    {id}
    role="alert"
    class={["text-sm wrap-anywhere text-destructive in-data-marked:text-foreground", className]}
  >
    {#each found as words (words)}<p><ProblemText why={words} fix={undefined} /></p>{/each}
  </div>
{/if}
