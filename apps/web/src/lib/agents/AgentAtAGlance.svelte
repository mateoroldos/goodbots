<script lang="ts">
  import { resolve } from "$app/paths";
  import { afterActivity, afterDates, afterTries } from "#lib/activity/after-activity.svelte.ts";
  import { agentTools, listAgents, toolProblems } from "#lib/agents/agents.remote.ts";
  import {
    briefWords,
    ruleWords,
    sourceWords,
    toolGroups,
    toolSources,
  } from "#lib/agents/tool-groups.ts";
  import { memoryPage } from "#lib/memory/memory-page.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import { installModel } from "#lib/models/models.remote.ts";
  import { dateWords, starting } from "#lib/schedules/schedule-words.ts";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import NotRead from "#lib/page/NotRead.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import { soon } from "#lib/soon.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  let { agentId, projectId }: { agentId: string; projectId: string | undefined } = $props();

  // The thread keeps the memories current.
  afterActivity(() => [installModel()]);

  // A connection that fails gives no tools, and one that is back gives them again.
  afterTries(() => [agentTools(agentId), toolProblems(agentId)]);

  afterDates(() => [listSchedules()]);

  /** How many of its schedules it names. */
  const few = 3;

  // A connection can take seconds to say what it gives, and the rest doesn't wait for it.
  const reading = $derived(agentTools(agentId));
  const readingProblems = $derived(toolProblems(agentId));
  const first = $derived(await soon(Promise.all([reading, readingProblems])));

  const isRead = $derived(first !== undefined || (reading.ready && readingProblems.ready));
  const hasFailed = $derived(reading.error !== undefined || readingProblems.error !== undefined);

  const coming = $derived(
    (await listSchedules()).coming.filter(({ agent }) => agent.id === agentId),
  );

  const memories = $derived(await listMemories());

  // Each counts what the page it opens lists.
  const remembered = $derived(
    [
      { place: "everywhere", words: "Remembers everywhere", id: undefined },
      ...(projectId ? [{ place: projectId, words: "Remembers here", id: projectId }] : []),
    ].flatMap(({ place, words, id }) => {
      const count = memories.filter(({ project }) => project?.id === id).length;

      return count === 0 ? [] : [{ place, words, count }];
    }),
  );

  const model = $derived(await installModel());

  // Not there once its file is gone: it has no tools then and thinks with nothing.
  const agent = $derived((await listAgents()).agents.find(({ id }) => id === agentId));

  const uses = $derived.by(() => {
    const tools = (reading.current ?? first?.[0])?.tools ?? [];
    const problems = readingProblems.current ?? first?.[1] ?? [];

    // Without a project, no tool reaches one.
    const own = toolGroups(tools).flatMap(({ kind, title, tools }) =>
      kind === "projects" && projectId === undefined ? [] : [{ title, words: briefWords(tools) }],
    );

    const sources = toolSources(tools, problems).flatMap(({ title, tools, problems }) => {
      const words = sourceWords(tools, problems);

      return words === undefined ? [] : [{ title, words }];
    });

    return [...own, ...sources].map(({ title, words }) => ({
      title,
      words,
      isQuiet: words === ruleWords.allow,
    }));
  });

  let canUse = $state<HTMLElement>();

  const line = "flex items-baseline justify-between gap-3 py-1";

  const link =
    "underline-offset-4 outline-none group-hover:underline after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-3 focus-visible:after:ring-ring/50";
</script>

{#if coming.length > 0}
  <section class="px-4 py-3">
    <h3 class="pb-1 text-xs font-medium text-muted-foreground">Does next</h3>
    <ul>
      {#each coming.slice(0, few) as { id, title, nextAt } (id)}
        <li class="group relative py-1 max-md:min-h-11">
          <a
            href={resolve("/schedules/[scheduleId]", { scheduleId: id })}
            class={["block truncate", link]}><AgentText text={title} /></a
          >
          {#if nextAt}
            <p class="text-xs text-muted-foreground tabular-nums">
              {starting(dateWords(nextAt, clock.now))}
            </p>
          {/if}
        </li>
      {/each}
    </ul>
    {#if coming.length > few}
      <p class="group relative py-1 text-muted-foreground max-md:py-3">
        <a href={resolve("/schedules")} class={link}>{coming.length - few} more</a>
      </p>
    {/if}
  </section>
{/if}

{#if agent && (!isRead || uses.length > 0)}
  <section class="px-4 py-3">
    <div class="group relative">
      <h3 class="pb-1 text-xs font-medium text-muted-foreground">
        <a bind:this={canUse} href={resolve("/agents/[agentId]", { agentId })} class={link}
          >Can use</a
        >
      </h3>
      {#if isRead}
        <ul>
          {#each uses as { title, words, isQuiet } (title)}
            <li class={line}>
              <span class="max-w-1/2 shrink-0 truncate">{title}</span>
              <span class={["text-right tabular-nums", isQuiet && "text-muted-foreground"]}
                >{words}</span
              >
            </li>
          {/each}
        </ul>
      {:else if hasFailed}
        <!-- Over the link, which covers all of this. -->
        <div class="relative z-1 w-fit">
          <NotRead queries={() => [reading, readingProblems]} onread={() => canUse?.focus()}
            >Couldn't read its tools.</NotRead
          >
        </div>
      {:else}
        <Waiting isLate>Asking your connections what they give</Waiting>
      {/if}
    </div>
  </section>
{/if}

{#if agent || remembered.length > 0}
  <section class="px-4 py-2">
    {#each remembered as { place, words, count } (place)}
      <p class={["group relative max-md:min-h-11 max-md:items-center", line]}>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- `memoryPage` resolves it -->
        <a href={memoryPage(place)} class={link}>{words}</a>
        <span class="text-muted-foreground tabular-nums"
          >{count === 1 ? "1 thing" : `${count} things`}</span
        >
      </p>
    {/each}
    {#if agent}
      <p class={["group relative max-md:min-h-11 max-md:items-center", line]}>
        <a
          href={agent.model ? resolve("/agents/[agentId]", { agentId }) : resolve("/model")}
          class={["shrink-0", link]}>Thinks with</a
        >
        <span class="min-w-0 truncate text-muted-foreground">
          {agent.model ?? (model.isSetUp ? model.name : "No model yet")}
        </span>
      </p>
    {/if}
  </section>
{/if}
