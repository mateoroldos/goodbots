<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import { addLink } from "#lib/links/links.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    projectId: string;
    /** Runs once it added one, before it closes. */
    onadd: () => void;
    onclose: () => void;
  }

  let { projectId, onadd, onclose }: Props = $props();

  // Its own form, which Kit drops with this piece: what it showed goes too.
  const form = untrack(() => addLink.for(projectId));

  let failure = $state<string>();
  let address = $state<HTMLElement | null>(null);

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.isComposing) {
      onclose();
    }
  }
</script>

<form
  {...form.enhance(async (sending) => {
    failure = await attempt(async () => {
      if (await sending.submit()) {
        onadd();
        onclose();
      } else {
        address?.focus();
      }
    }, "Add it again");
  })}
  class="grid gap-2 py-2"
>
  <input {...form.fields.projectId.as("hidden", projectId)} />
  <div class="flex flex-wrap gap-2">
    <Input
      {...form.fields.url.as("text")}
      bind:ref={address}
      {@attach (input) => input.focus()}
      inputmode="url"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      maxlength={2048}
      aria-label="Address"
      placeholder="example.org/page"
      class="flex-1 basis-56 max-sm:h-11"
      onkeydown={closeOnEscape}
    />
    <Input
      {...form.fields.title.as("text")}
      autocomplete="off"
      aria-label="Name"
      placeholder="Name, if you like"
      class="flex-1 basis-40 max-sm:h-11"
      onkeydown={closeOnEscape}
    />
    <div class="flex gap-1">
      <WorkButton type="submit" class="max-sm:h-11" isWorking={form.pending > 0}
        >Add link</WorkButton
      >
      <Button variant="ghost" class="max-sm:h-11" onclick={onclose}>Cancel</Button>
    </div>
  </div>
  <div role="alert" class="text-sm text-destructive empty:hidden">
    {#each form.fields.allIssues() ?? [] as issue (issue.message)}<p>{issue.message}</p>{/each}
    {#if failure !== undefined}<p>{failure}</p>{/if}
  </div>
</form>
