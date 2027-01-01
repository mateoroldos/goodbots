<script lang="ts">
  import { untrack } from "svelte";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import AgentForm from "#lib/agents/AgentForm.svelte";
  import { editAgent, openAgent } from "#lib/agents/agents.remote.ts";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  let { agentId }: { agentId: string } = $props();

  // The page makes this anew for each agent.
  const reading = untrack(() => openAgent(agentId));

  // Kit can keep an earlier read. An edit starts from the file as it is now.
  if (reading.ready) {
    await reading.refresh();
  }

  const opened = $derived(await reading);

  // Until its file is one goodbots can read again. Then what you edit stays as you opened it.
  afterActivity(() => (opened ? [] : [reading]));

  // Of this agent on this page alone, so what you typed goes when you leave it.
  const form = $derived(editAgent.for(agentId));
  const { digest } = $derived(form.fields);
</script>

<PageTitle title="Edit {opened?.name ?? agentId}" />
<PageBar
  title="Edit"
  parents={[
    { title: "Agents", href: resolve("/agents") },
    { title: opened?.name ?? agentId, href: resolve("/agents/[agentId]", { agentId }) },
  ]}
/>

<PageColumn>
  <hgroup class="grid min-w-0 gap-1">
    <Headline>Edit {opened?.name ?? agentId}</Headline>
    <BrokenFiles {agentId}>
      <p class="text-sm text-muted-foreground">
        No file in the workspace has this name: renamed or removed.
      </p>
    </BrokenFiles>
  </hgroup>

  {#if opened}
    <AgentForm {form} start={opened} submit={() => "Save"} again="Save it again">
      <input {...form.fields.agentId.as("hidden", agentId)} />
      <!-- As it was sent, so a refused edit stays refused until you open the file as it is now. -->
      <input {...digest.as("hidden", digest.value() ?? opened.digest)} />

      {#snippet beside()}
        <Button href={resolve("/agents/[agentId]", { agentId })} variant="ghost" class="max-sm:h-12"
          >Cancel</Button
        >
      {/snippet}
    </AgentForm>
  {/if}
</PageColumn>
