<script lang="ts">
  import Conversation from "#lib/threads/Conversation.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const thread = $derived(data.threads.find(({ id }) => id === data.threadId));

  const agent = $derived(
    data.agents.find(({ id }) => id === thread?.agentId)?.name ?? "The agent",
  );
</script>

<header>
  <h2>{thread?.title ?? "Thread"}</h2>
  <span>with {agent}</span>
</header>

{#key data.threadId}
  <Conversation threadId={data.threadId} messages={data.messages} {agent} />
{/key}

<style>
  header {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--line);
  }

  h2 {
    margin: 0;
    font-size: 22px;
  }

  span {
    color: var(--muted);
  }
</style>
