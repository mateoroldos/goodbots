<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { untrack } from "svelte";
  import { agentFolder, listAgents } from "#lib/agents/agents.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { isWritingFirst, unsentFirst, unsentReply } from "#lib/threads/drafts.svelte.ts";
  import MessageBox from "#lib/threads/MessageBox.svelte";
  import { startingAgent } from "#lib/threads/starting-agent.ts";
  import { listThreads, startThread } from "#lib/threads/threads.remote.ts";

  interface Props {
    /** The project the thread starts in, until you choose another or none. */
    projectId?: string | undefined;
    /** Whether you can type as the page opens. */
    autofocus?: boolean;
  }

  let { projectId, autofocus = false }: Props = $props();

  const { agentId, projectId: project } = startThread.fields;

  const draft = unsentFirst();

  // Without a project to start in, the last one you chose stays only with the words you wrote for it.
  untrack(() => {
    if (projectId !== undefined || !isWritingFirst()) {
      draft.projectId = projectId;
    }
  });

  const agents = $derived(await listAgents());
  const projects = $derived(await listProjects());
  const threads = $derived(await listThreads());

  untrack(() => {
    const starting = startingAgent({
      agents,
      writingTo: isWritingFirst() ? agentId.value() : undefined,
      threads: threads.filter(
        (thread) => projectId === undefined || thread.projectId === projectId,
      ),
    });

    if (starting !== undefined) {
      agentId.set(starting);
    }
  });

  /** The project chosen, if it exists: an address can name any. */
  const chosen = $derived(projects.find(({ id }) => id === draft.projectId)?.id);

  /** Both menus shrink, so Send keeps its place beside long names. */
  const width = "min-w-0 max-w-56 max-sm:max-w-32";

  const menu =
    "[&_select]:field-sizing-content [&_select]:truncate [&_select]:border-transparent [&_select]:text-muted-foreground max-sm:[&_select]:h-11! dark:[&_select]:bg-transparent dark:[&_select]:hover:bg-transparent [&_select]:hover:text-foreground";

  async function open() {
    const { threadId } = startThread.result ?? {};

    if (threadId === undefined) {
      return;
    }

    await goto(resolve("/threads/[threadId]", { threadId }));

    // You go on writing there. A thread you only open leaves the focus, as it would raise a phone's keyboard.
    unsentReply(threadId).form.element?.querySelector("textarea")?.focus();
  }

  const example = "---\nname: Randal\n---\n\nYou are Randal, a personal agent. Be brief.";
</script>

{#if agents.length === 0}
  {@const folder = await agentFolder()}
  <div class="grid content-start gap-3">
    <p class="font-medium">Create your first agent</p>
    <p class="text-muted-foreground">
      An agent is a text file you write. Save this one as <code>{folder}/randal.md</code>, change
      what you like, and reload the page.
    </p>
    <pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm">{example}</pre>
  </div>
{:else}
  <div class="mt-auto">
    <MessageBox
      form={startThread}
      {draft}
      label="First message"
      placeholder="Ask something, or hand it over"
      {autofocus}
      onsent={open}
    >
      {#if chosen !== undefined}
        <input {...project.as("hidden", chosen)} />
      {/if}

      {#snippet under()}
        {#if agents.length > 1}
          <NativeSelect
            size="sm"
            class={[width, menu]}
            aria-label="Agent"
            {...agentId.as("select")}
          >
            {#each agents as agent (agent.id)}
              <NativeSelectOption value={agent.id}>{agent.name}</NativeSelectOption>
            {/each}
          </NativeSelect>
        {:else}
          <input {...agentId.as("hidden", agents[0]?.id ?? "")} />
          <span class="truncate px-2 text-sm text-muted-foreground">{agents[0]?.name}</span>
        {/if}

        {#if projects.length > 0}
          <div class={["relative", width]}>
            {#if chosen === undefined}
              <PlusIcon
                aria-hidden="true"
                class="pointer-events-none absolute top-1/2 left-2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
            {/if}
            <NativeSelect
              size="sm"
              class={["max-w-full", menu, chosen === undefined && "[&_select]:pl-7"]}
              aria-label="Project"
              bind:value={
                () => chosen ?? "", (id) => (draft.projectId = id === "" ? undefined : id)
              }
            >
              <NativeSelectOption value=""
                >{chosen === undefined ? "Project" : "No project"}</NativeSelectOption
              >
              {#each projects as { id, title } (id)}
                <NativeSelectOption value={id}>{title}</NativeSelectOption>
              {/each}
            </NativeSelect>
          </div>
        {/if}
      {/snippet}
    </MessageBox>
  </div>
{/if}
