<script lang="ts">
  import type { CallLine } from "#lib/approvals/call-view.ts";
  import CallTitle from "#lib/approvals/CallTitle.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  let { call }: { call: CallLine } = $props();
</script>

<CallTitle {call} />{#if call.detail !== undefined}: <AgentText text={call.detail} />{/if}
