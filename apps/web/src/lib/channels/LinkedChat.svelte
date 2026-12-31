<script lang="ts">
  import Failure from "#lib/page/Failure.svelte";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { attempt } from "#lib/attempt.ts";
  import { talkTo } from "#lib/channels/channels.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { readable } from "#lib/text/agent-text.ts";

  interface Props {
    bot: { readonly username: string; readonly name: string } | undefined;
    /** What you are called there. */
    linkedTo: string;
    /** Whom a new thread there is with. */
    agentId: string | undefined;
  }

  let { bot, linkedTo, agentId }: Props = $props();

  const id = $props.id();

  const { agents } = $derived(await listAgents());
  const agent = $derived(agents.find(({ id }) => id === agentId));

  let failure = $state<string>();

  async function choose(select: HTMLSelectElement) {
    const next = agents.find(({ id }) => id === select.value);

    if (next === undefined) {
      return;
    }

    failure = undefined;
    failure = await attempt(() => talkTo(next.id), "Choose again");

    // The one goodbots still has, so the other can be chosen again.
    if (failure !== undefined && agent) {
      select.value = agent.id;
    }
  }
</script>

<div class="grid gap-3 text-sm">
  <dl
    class="grid divide-y *:flex *:min-h-11 *:items-center *:flex-wrap *:justify-between *:gap-x-6 *:py-1.5 [&_dt]:shrink-0 [&_dt]:text-muted-foreground"
  >
    {#if bot}
      <div>
        <dt>Bot</dt>
        <dd class="min-w-0 text-right wrap-anywhere">
          <AgentText text={bot.name} />
          <a
            href="https://t.me/{bot.username}"
            target="_blank"
            rel="external noopener noreferrer"
            class="rounded-sm text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >@{bot.username}</a
          >
        </dd>
      </div>
    {/if}
    <div>
      <dt>Answers only</dt>
      <dd class="min-w-0 text-right wrap-anywhere"><AgentText text={linkedTo} /></dd>
    </div>
    {#if agent}
      <div>
        <dt><label for="{id}-agent">New threads go to</label></dt>
        <dd class="min-w-0">
          {#if agents.length > 1}
            <NativeSelect
              id="{id}-agent"
              class="max-w-56"
              aria-describedby="{id}-note"
              value={agent.id}
              onchange={({ currentTarget }) => void choose(currentTarget)}
            >
              {#each agents as { id, name } (id)}
                <NativeSelectOption value={id}>{readable(name)}</NativeSelectOption>
              {/each}
            </NativeSelect>
          {:else}
            <AgentText text={agent.name} />
          {/if}
        </dd>
      </div>
    {/if}
  </dl>
  <Failure why={failure} />
  <p id="{id}-note" class="max-w-prose text-muted-foreground">
    {#if agents.length > 1}Choosing another agent starts a new thread with your next message.{/if}
    In the chat, <code class="font-mono text-foreground">/new</code> starts another thread, and
    <code class="font-mono text-foreground">/stop</code> stops what the agent is doing.
  </p>
</div>
