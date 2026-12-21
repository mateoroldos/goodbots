<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { isHttpError } from "@sveltejs/kit";
  import { agentVersions, restoreVersion } from "#lib/agents/agents.remote.ts";
  import VersionDiff from "#lib/agents/VersionDiff.svelte";

  let { agentId }: { agentId: string } = $props();

  /** The version each page shown comes after; the first comes after none. */
  let afters = $state<Array<string | undefined>>([undefined]);

  /** The versions you opened, so a diff is read only when you ask for it. */
  let opened = $state<Array<string>>([]);

  const pages = $derived(
    await Promise.all(afters.map((after) => agentVersions({ agentId, after }))),
  );

  const versions = $derived(pages.flatMap((page) => page.versions));
  const hasMore = $derived(pages.at(-1)?.hasMore ?? false);

  const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  /** The version being restored, and what the last restore has to say, by version. */
  let restoring = $state<string>();
  let said = $state<{ versionId: string; text: string; failed: boolean }>();

  async function restore(versionId: string) {
    restoring = versionId;
    said = undefined;

    try {
      const made = await restoreVersion({ agentId, versionId });

      // The pages after the first start after a version the first no longer ends with.
      afters = [undefined];

      if (!made) {
        said = { versionId, text: "The file already reads as this version.", failed: false };
      }
    } catch (error) {
      said = {
        versionId,
        failed: true,
        text: isHttpError(error)
          ? error.body.message
          : "Couldn't reach goodbots. Restore again once you're back online.",
      };
    } finally {
      restoring = undefined;
    }
  }
</script>

<section aria-labelledby="history" class="grid gap-3">
  <h2 id="history" class="text-sm font-medium text-muted-foreground">History</h2>
  {#if versions.length === 0}
    <p class="text-muted-foreground">No version of this agent's file yet.</p>
  {:else}
    <ol class="grid gap-1">
      {#each versions as version (version.id)}
        <li class="min-w-0">
          <details
            class="group rounded-md border px-3 py-2"
            ontoggle={(event) => {
              if (event.currentTarget.open && !opened.includes(version.id)) {
                opened.push(version.id);
              }
            }}
          >
            <summary class="grid cursor-pointer list-none gap-0.5">
              <span class="text-pretty group-open:font-medium">{version.message}</span>
              <span class="flex gap-2 text-xs text-muted-foreground">
                <span>{version.author}</span>
                <time datetime={version.at} class="tabular-nums"
                  >{when.format(new Date(version.at))}</time
                >
                <code class="ml-auto font-mono">{version.id.slice(0, 7)}</code>
              </span>
            </summary>
            {#if opened.includes(version.id)}
              <VersionDiff {agentId} versionId={version.id} />
              <div class="mt-2 flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restoring !== undefined}
                  onclick={() => restore(version.id)}
                  >{restoring === version.id ? "Restoring…" : "Restore this version"}</Button
                >
                {#if said?.versionId === version.id}
                  <p
                    role={said.failed ? "alert" : "status"}
                    class={["text-sm", said.failed ? "text-destructive" : "text-muted-foreground"]}
                  >
                    {said.text}
                  </p>
                {/if}
              </div>
            {/if}
          </details>
        </li>
      {/each}
    </ol>
    {#if hasMore}
      <Button
        variant="outline"
        class="justify-self-start"
        onclick={() => {
          const last = versions.at(-1)?.id;

          // A second click while the page loads asks for the same one.
          if (!afters.includes(last)) {
            afters.push(last);
          }
        }}>Older versions</Button
      >
    {/if}
  {/if}
</section>
