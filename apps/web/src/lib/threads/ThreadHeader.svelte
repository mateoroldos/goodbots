<script lang="ts">
  import { resolve } from "$app/paths";
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { conversation, renameThread } from "#lib/threads/threads.remote.ts";

  let { threadId }: { threadId: string } = $props();

  const { title, isUnnamed, project, agentId, agent, agentIsGone } = $derived(
    await conversation(threadId),
  );

  let renaming = $state(false);

  const quiet = "text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
</script>

<!-- On a phone this is the page's only header, so it holds the way back. -->
<header
  class="flex min-h-14 shrink-0 items-center gap-2.5 px-6 text-sm max-md:min-h-15 max-md:gap-1 max-md:pr-4 max-md:pl-2"
>
  <Button
    href={resolve("/")}
    variant="ghost"
    size="icon"
    class="size-11 md:hidden"
    aria-label="Back to Home"><CaretLeftIcon class="size-5" /></Button
  >
  {#if renaming}
    <form
      {...renameThread.enhance(async (form) => {
        if (await form.submit()) {
          renaming = false;
        }
      })}
      class="flex min-w-0 flex-wrap items-center gap-2 py-2"
    >
      <input {...renameThread.fields.threadId.as("hidden", threadId)} />
      <Input
        {...renameThread.fields.title.as("text")}
        class="w-56"
        aria-label="Title"
        required
        autofocus
        onkeydown={(event) => {
          if (event.key === "Escape" && !event.isComposing) {
            renaming = false;
          }
        }}
      />
      <Button type="submit" size="sm" class="max-md:h-11" disabled={renameThread.pending > 0}
        >Save</Button
      >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="max-md:h-11"
        onclick={() => (renaming = false)}>Cancel</Button
      >
      {#each renameThread.fields.title.issues() ?? [] as issue (issue.message)}
        <p class="text-destructive">{issue.message}</p>
      {/each}
    </form>
  {:else}
    <div class="flex min-w-0 items-center gap-2.5 max-md:grid max-md:gap-0">
      <h1 class="grid min-w-0 font-medium max-md:text-base">
        <button
          type="button"
          title="Rename {title}"
          class={[
            "truncate rounded-sm text-left underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50",
            isUnnamed && "text-muted-foreground",
          ]}
          onclick={() => {
            // The title as it is now: one that changes while you type leaves your words alone.
            renameThread.fields.title.set(title);
            renaming = true;
          }}>{title}</button
        >
      </h1>
      {#if project}
        <a
          href={resolve("/projects/[projectId]", { projectId: project.id })}
          class={["flex min-w-0 items-center gap-1.5", quiet]}
        >
          <FolderIcon aria-hidden="true" class="shrink-0 max-md:hidden" />
          <span class="truncate">{project.title}</span>
        </a>
      {/if}
    </div>
    <a
      href={resolve("/agents/[agentId]", { agentId })}
      class={["ml-auto max-w-2/5 shrink-0 truncate pl-2", quiet]}
      >{agent}{#if agentIsGone}&nbsp;(renamed or removed){/if}</a
    >
  {/if}
</header>
