<script lang="ts">
  import type { ListedAgent } from "#lib/agents/agents.remote.ts";
  import FirstStarts from "#lib/first-run/FirstStarts.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  let { agent }: { agent: ListedAgent } = $props();
</script>

<Headline>Say hello to {agent.name}.</Headline>
<NewThreadBox agentId={agent.id} />
<FirstStarts />
