<script lang="ts">
  import ArrowUpIcon from "phosphor-svelte/lib/ArrowUpIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating } from "$app/state";
  import { isHttpError } from "@sveltejs/kit";
  import { Button } from "@goodbots/ui/ui/button";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { untrack } from "svelte";
  import { agentFolder, listAgents } from "#lib/agents/agents.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { unsentFirst, unsentReply } from "#lib/threads/drafts.svelte.ts";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";
  import { startThread } from "#lib/threads/threads.remote.ts";

  interface Props {
    /** The project the thread starts in, until you choose another or none. */
    projectId?: string | undefined;
    /** Whether you can type as the page opens. */
    autofocus?: boolean;
  }

  let { projectId, autofocus = false }: Props = $props();

  const { text, agentId, projectId: project, messageId } = startThread.fields;

  const draft = unsentFirst();
  const isEmpty = $derived((text.value() ?? "").trim() === "");

  // Without a project to start in, the last one you chose stays only with the words you wrote for it.
  untrack(() => {
    if (projectId !== undefined || isEmpty) {
      draft.projectId = projectId;
    }
  });

  const agents = $derived(await listAgents());
  const projects = $derived(await listProjects());

  /** The project chosen, if it exists: an address can name any. */
  const chosen = $derived(projects.find(({ id }) => id === draft.projectId)?.id);

  let failure = $state<string>();

  const problems = $derived([
    ...(text.issues() ?? []),
    ...(agentId.issues() ?? []),
    ...(project.issues() ?? []),
  ]);

  const menu =
    "min-w-0 max-w-56 max-sm:max-w-32 [&_select]:field-sizing-content [&_select]:truncate [&_select]:border-transparent [&_select]:text-muted-foreground max-sm:[&_select]:h-11! dark:[&_select]:bg-transparent dark:[&_select]:hover:bg-transparent [&_select]:hover:text-foreground";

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
  <form
    {...startThread.enhance(async (form) => {
      if (isEmpty) {
        return;
      }

      failure = undefined;

      // A send that fails stays here to send again, where Kit would otherwise replace the page with its error page.
      try {
        if (await draft.send(() => form.submit())) {
          const { threadId } = startThread.result ?? {};

          // Not once you left for another page: a thread that starts doesn't take you from it.
          if (threadId !== undefined && form.element.isConnected && navigating.to === null) {
            await goto(resolve("/threads/[threadId]", { threadId }));

            // You go on writing there. A thread you only open leaves the focus, as it would raise a phone's keyboard.
            unsentReply(threadId).form.element?.querySelector("textarea")?.focus();
          }
        }
      } catch (error) {
        failure = isHttpError(error)
          ? error.body.message
          : "Couldn't reach goodbots. Send again once you're back online.";
      }
    })}
    class="mt-auto grid grid-cols-1 gap-2"
  >
    <input {...messageId.as("hidden", draft.messageId)} />
    {#if chosen !== undefined}
      <input {...project.as("hidden", chosen)} />
    {/if}

    <div
      class="rounded-xl border bg-background shadow-sm transition-colors focus-within:border-ring dark:bg-input/30"
    >
      <!-- svelte-ignore a11y_autofocus -->
      <Textarea
        {...text.as("text")}
        aria-label="First message"
        placeholder="Ask something, or hand it over"
        class="max-h-80 resize-none border-0 bg-transparent px-4 pt-4 focus-visible:ring-0 md:text-base dark:bg-transparent"
        required
        {autofocus}
        onkeydown={(event) =>
          sendOnEnter(event, {
            form: event.currentTarget.form,
            canSend: !isEmpty && startThread.pending === 0,
          })}
      />

      <div class="flex items-center gap-1 p-2">
        {#if agents.length > 1}
          <NativeSelect size="sm" class={menu} aria-label="Agent" {...agentId.as("select")}>
            {#each agents as agent (agent.id)}
              <NativeSelectOption value={agent.id}>{agent.name}</NativeSelectOption>
            {/each}
          </NativeSelect>
        {:else}
          <input {...agentId.as("hidden", agents[0]?.id ?? "")} />
          <span class="truncate px-2 text-sm text-muted-foreground">{agents[0]?.name}</span>
        {/if}

        {#if projects.length > 0}
          <div class="relative min-w-0">
            {#if chosen === undefined}
              <PlusIcon
                aria-hidden="true"
                class="pointer-events-none absolute top-1/2 left-2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
            {/if}
            <NativeSelect
              size="sm"
              class={[menu, chosen === undefined && "[&_select]:pl-7"]}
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

        <!-- Filled once there is something to send. It waits with `aria-disabled`: `disabled` would drop the focus a
             failed send needs to try again. -->
        <Button
          type="submit"
          size="icon"
          variant={isEmpty ? "secondary" : "default"}
          class="ml-auto rounded-full aria-disabled:opacity-50 max-sm:size-11"
          aria-label="Send"
          aria-disabled={startThread.pending > 0}
          onclick={(event) => {
            if (startThread.pending > 0) {
              event.preventDefault();
            }
          }}><ArrowUpIcon weight="bold" /></Button
        >
      </div>
    </div>

    {#each problems as { message } (message)}
      <p class="text-sm text-destructive">{message}</p>
    {/each}
    {#if failure !== undefined}
      <p role="alert" class="text-sm text-destructive">{failure}</p>
    {/if}
  </form>
{/if}
