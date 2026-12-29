<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { untrack } from "svelte";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import FirstAgent from "#lib/agents/FirstAgent.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import CannotAnswer from "#lib/models/CannotAnswer.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { isWritingFirst, unsentFirst, unsentReply } from "#lib/threads/drafts.svelte.ts";
  import MessageBox from "#lib/threads/MessageBox.svelte";
  import { startingAgent } from "#lib/threads/starting-agent.ts";
  import { listThreads, startThread } from "#lib/threads/threads.remote.ts";

  interface Props {
    /** The project the thread starts in, until you choose another or none. */
    projectId?: string | undefined;
    /** Whether it is on that project's page, so it starts in no other, and is one line. */
    isInProject?: boolean;
    /** The agent the thread starts with, until you choose another. */
    agentId?: string;
    /** Whether you can type as the page opens. */
    autofocus?: boolean;
  }

  let { projectId, isInProject = false, agentId: startsWith, autofocus = false }: Props = $props();

  const { agentId, projectId: project } = startThread.fields;

  const draft = unsentFirst();

  // Without a project to start in, the last one you chose stays only with the words you wrote for it.
  untrack(() => {
    if (projectId !== undefined || !isWritingFirst()) {
      draft.projectId = projectId;
    }
  });

  const { agents } = $derived(await listAgents());
  const projects = $derived(await listProjects());
  const threads = $derived(await listThreads());

  untrack(() => {
    const starting = startingAgent({
      agents,
      writingTo: isWritingFirst() ? agentId.value() : undefined,
      pageOf: startsWith,
      threads: threads.filter(
        (thread) => projectId === undefined || thread.projectId === projectId,
      ),
    });

    if (starting !== undefined) {
      agentId.set(starting);
    }
  });

  const agent = $derived(agents.find(({ id }) => id === agentId.value()));

  /** The project chosen, if it exists: an address can name any. */
  const chosen = $derived(
    projects.find(({ id }) => id === (isInProject ? projectId : draft.projectId))?.id,
  );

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
</script>

{#if agents.length === 0}
  <FirstAgent />
{:else}
  <div class="grid grid-cols-1 gap-3">
    <MessageBox
      form={startThread}
      {draft}
      agentId={agent?.id}
      label="First message"
      placeholder={startsWith === undefined && !isInProject
        ? "Ask something, or hand it over"
        : `Write to ${agent?.name}`}
      before={isInProject && agents.length > 1 ? agentMenu : undefined}
      under={isInProject ? undefined : menus}
      {autofocus}
      onsent={open}
    >
      {#if chosen !== undefined}
        <input {...project.as("hidden", chosen)} />
      {/if}
      {#if agents.length === 1}
        <input {...agentId.as("hidden", agents[0]?.id ?? "")} />
      {/if}
    </MessageBox>

    {#if agent}
      <CannotAnswer
        {agent}
        onanswered={() => startThread.element?.querySelector("textarea")?.focus()}
      />
    {/if}
  </div>
{/if}

{#snippet agentMenu()}
  <div class={["relative", width]}>
    {#if agent}
      <AgentFace
        {agent}
        class="pointer-events-none absolute top-1/2 left-2 z-10 -translate-y-1/2"
      />
    {/if}
    <NativeSelect
      size="sm"
      class={[
        "max-w-full [&_select]:pl-7.5",
        menu,
        // On a phone a line has room for the face alone. The words in the box say its name.
        isInProject &&
          "max-sm:[&_option]:text-foreground max-sm:[&_select]:w-14 max-sm:[&_select]:text-transparent!",
      ]}
      aria-label="Agent"
      {...agentId.as("select")}
    >
      {#each agents as { id, name } (id)}
        <NativeSelectOption value={id}>{name}</NativeSelectOption>
      {/each}
    </NativeSelect>
  </div>
{/snippet}

{#snippet menus()}
  {#if agents.length > 1}
    {@render agentMenu()}
  {:else if agents[0]}
    <span class="flex min-w-0 items-center gap-1.5 px-2 text-sm text-muted-foreground">
      <AgentFace agent={agents[0]} /><span class="truncate">{agents[0].name}</span>
    </span>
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
        bind:value={() => chosen ?? "", (id) => (draft.projectId = id === "" ? undefined : id)}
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
