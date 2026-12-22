<script lang="ts">
  import type { CallView } from "#lib/approvals/call-view.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  let { call }: { call: Pick<CallView, "title" | "tool"> } = $props();
</script>

<!-- A tool's name is its agent's to choose, so it is set as code and never reads as goodbots' own words. -->
<AgentText text={call.title} />{#if call.tool !== undefined}&nbsp;<bdo
    dir="ltr"
    class="font-mono text-[0.95em] font-normal">{call.tool}</bdo
  >{/if}
