<script lang="ts">
  import type { CallView } from "#lib/tools/call-view.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  let { call }: { call: Pick<CallView, "title" | "others"> } = $props();
</script>

<!-- A tool's name is its agent's to choose, so it is set as code and never reads as goodbots' own words. -->
<AgentText text={call.title} />{#if call.others && !call.others.inTitle}&nbsp;<bdo
    dir="ltr"
    class="font-mono text-[0.95em] font-normal">{call.others.name}</bdo
  >{/if}
