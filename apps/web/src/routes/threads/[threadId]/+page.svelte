<script lang="ts">
  import { page } from "$app/state";
  import Conversation from "#lib/threads/Conversation.svelte";

  const threadId = $derived(page.params.threadId ?? "");
</script>

{#key threadId}
  <Conversation {threadId} />
{/key}
