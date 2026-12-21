<script lang="ts">
  import { page } from "$app/state";
  import { isHttpError } from "@sveltejs/kit";
  import { Button } from "@goodbots/ui/ui/button";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { agentFolder, listAgents } from "#lib/agents/agents.remote.ts";
  import { nextMessageId } from "#lib/threads/message-id.ts";
  import { startThread } from "#lib/threads/threads.remote.ts";

  /** The project the thread belongs to; without one, the thread stands on its own. */
  const projectId = $derived(page.url.searchParams.get("projectId"));

  const agents = $derived(await listAgents());

  // One id for the draft's message, so sending it again after a failure starts one thread, not two.
  const messageId = nextMessageId();

  let unsent = $state<string>();

  const example = "---\nname: Randal\n---\n\nYou are Randal, a personal agent. Be brief.";
</script>

<div class="flex h-full flex-col">
  <header class="flex items-baseline gap-2 border-b px-8 py-4">
    <h1 class="text-lg font-semibold tracking-tight">New thread</h1>
    <span class="text-sm text-muted-foreground">It is saved with your first message.</span>
  </header>

  {#if agents.length === 0}
    {@const folder = await agentFolder()}
    <div class="mx-auto grid w-full max-w-2xl flex-1 content-start gap-3 px-8 py-6">
      <p class="font-medium">Create your first agent</p>
      <p class="text-muted-foreground">
        An agent is a text file you write. Save this one as <code>{folder}/randal.md</code>, change
        what you like, and reload the page.
      </p>
      <pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm">{example}</pre>
    </div>
  {:else}
    <div class="mx-auto w-full max-w-2xl flex-1 px-8 py-6">
      <p class="text-muted-foreground">Say what you need. Your agent answers here.</p>
    </div>

    <form
      {...startThread.enhance(async (form) => {
        unsent = undefined;

        // A send that fails stays here to send again, where Kit would otherwise replace the page with its error page.
        try {
          // Sent, the draft is gone: the form outlives this page, and would offer the message again on the next.
          if (await form.submit()) {
            startThread.fields.text.set("");
          }
        } catch (failure) {
          unsent = isHttpError(failure)
            ? failure.body.message
            : "Couldn't reach goodbots. Send again once you're back online.";
        }
      })}
      class="mx-auto grid w-full max-w-2xl gap-2 px-8 pb-8"
    >
      {#if projectId}
        <input {...startThread.fields.projectId.as("hidden", projectId)} />
      {/if}
      <input {...startThread.fields.messageId.as("hidden", messageId)} />

      {#if agents.length > 1}
        <NativeSelect aria-label="Agent" {...startThread.fields.agentId.as("select")}>
          {#each agents as agent (agent.id)}
            <NativeSelectOption value={agent.id}>{agent.name}</NativeSelectOption>
          {/each}
        </NativeSelect>
      {:else}
        <input {...startThread.fields.agentId.as("hidden", agents[0]?.id ?? "")} />
      {/if}
      {#each startThread.fields.agentId.issues() ?? [] as issue (issue.message)}
        <p class="text-sm text-destructive">{issue.message}</p>
      {/each}

      <div class="flex items-end gap-2">
        <!-- svelte-ignore a11y_autofocus -->
        <Textarea
          {...startThread.fields.text.as("text")}
          aria-label="First message"
          placeholder="Write your first message"
          rows={2}
          required
          autofocus
        />
        <Button type="submit" disabled={startThread.pending > 0}>Send</Button>
      </div>
      {#each [...(startThread.fields.text.issues() ?? []), ...(startThread.fields.projectId.issues() ?? [])] as issue (issue.message)}
        <p class="text-sm text-destructive">{issue.message}</p>
      {/each}
      {#if unsent !== undefined}
        <p role="alert" class="text-sm text-destructive">{unsent}</p>
      {/if}
    </form>
  {/if}
</div>
