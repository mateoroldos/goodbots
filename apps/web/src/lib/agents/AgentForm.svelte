<script lang="ts">
  import { Schema } from "effect";
  import type { Snippet } from "svelte";
  import { hydratable, untrack } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  import type { AgentDraft } from "@goodbots/domain/agent";
  import { Face } from "@goodbots/domain/face";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import type { createAgent, editAgent } from "#lib/agents/agents.remote.ts";
  import FaceMaker from "#lib/agents/FaceMaker.svelte";
  import { isChanged } from "#lib/agents/is-changed.ts";
  import { attempt } from "#lib/attempt.ts";

  interface Props {
    /** The form that sends it. */
    form: ReturnType<typeof createAgent.for> | ReturnType<typeof editAgent.for>;
    /** What the fields hold when they open. */
    start: AgentDraft;
    /** What the button says, for the name as it is written. */
    submit: (name: string) => string;
    /** What to do once goodbots can be reached: "Save it again". */
    again: string;
    /** The hidden fields it is sent with. */
    children?: Snippet;
    /** What goes beside the button. */
    beside: Snippet;
  }

  let { form, start, submit, again, children, beside }: Props = $props();

  const id = $props.id();

  const fields = $derived(form.fields);
  const isSending = $derived(form.pending > 0);

  let failure = $state<string>();

  const isFace = Schema.is(Face);

  // The server's choice, so the page the browser takes over shows the same one. Without JavaScript a refused form comes
  // back with the face it was sent with.
  let face = $state.raw(
    hydratable("agent-face", () => {
      const sent = fields.face.value();

      return isFace(sent) ? sent : start.face;
    }),
  );

  const name = $derived((fields.name.value() ?? start.name).trim());

  const firstFace = untrack(() => face);

  const isUnsaved = $derived(
    isChanged(
      { ...start, face: firstFace },
      { name, instructions: fields.instructions.value() ?? start.instructions, face },
    ),
  );

  beforeNavigate(({ type, cancel }) => {
    // Sending it leaves too, once it is saved.
    if (!isUnsaved || isSending) {
      return;
    }

    // Closing the tab: the browser asks in its own words.
    if (type === "leave" || !confirm("Leave without saving? What you changed here will be lost.")) {
      cancel();
    }
  });
</script>

{#snippet issues(of: string, found: ReadonlyArray<{ message: string }> | undefined)}
  <div id="{id}-{of}-issues" role="alert" class="text-sm text-destructive empty:hidden">
    {#each found ?? [] as { message } (message)}<p>{message}</p>{/each}
  </div>
{/snippet}

<form
  {...form.enhance(async ({ element, submit }) => {
    failure = undefined;

    failure = await attempt(async () => {
      // A refused form keeps what you typed and takes you to the first field to change.
      if (!(await submit())) {
        element.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      }
    }, again);
  })}
  class="grid grid-cols-1 gap-x-6 gap-y-5 text-sm sm:grid-cols-[11.5rem_minmax(0,1fr)]"
>
  {@render children?.()}
  <FaceMaker {name} bind:face />
  {#if face}
    <input {...fields.face.kind.as("hidden", face.kind)} />
    <input {...fields.face.skin.as("hidden", face.skin)} />
    <input {...fields.face.tee.as("hidden", face.tee)} />
    <input {...fields.face.background.as("hidden", face.background)} />
    {#if face.head}<input {...fields.face.head.as("hidden", face.head)} />{/if}
    {#if face.eyes}<input {...fields.face.eyes.as("hidden", face.eyes)} />{/if}
    {#if face.face}<input {...fields.face.face.as("hidden", face.face)} />{/if}
    {#if face.clothes}<input {...fields.face.clothes.as("hidden", face.clothes)} />{/if}
  {/if}

  <div class="grid gap-4">
    <div class="grid gap-1.5">
      <Label for="{id}-name" class="font-normal text-muted-foreground">Name</Label>
      <Input
        id="{id}-name"
        {...fields.name.as("text", start.name)}
        class="font-medium max-sm:h-12 sm:h-9"
        autocomplete="off"
        required
        aria-describedby="{id}-name-issues"
      />
      {@render issues("name", fields.name.issues())}
    </div>

    <div class="grid gap-1.5">
      <Label for="{id}-instructions" class="font-normal text-muted-foreground">Instructions</Label>
      <Textarea
        id="{id}-instructions"
        {...fields.instructions.as("text", start.instructions)}
        class="max-h-[60vh] min-h-43 resize-y p-3 font-serif text-base leading-normal md:text-base"
        required
        aria-describedby="{id}-instructions-help {id}-instructions-issues"
      />
      <p id="{id}-instructions-help" class="text-xs text-muted-foreground">
        Say what it's for and how it should talk to you. Markdown works.
      </p>
      {@render issues("instructions", fields.instructions.issues())}
    </div>
  </div>

  <div class="grid grid-cols-1 gap-2 sm:col-span-2">
    <div class="flex items-center gap-3.5 max-sm:grid max-sm:grid-cols-1">
      <!-- It waits with `aria-disabled`: `disabled` would drop the focus a failed send needs to try again. -->
      <Button
        type="submit"
        class="min-w-0 shrink aria-disabled:opacity-50 max-sm:h-12"
        aria-disabled={isSending}
        onclick={(event) => {
          if (isSending) {
            event.preventDefault();
          }
        }}><span class="truncate">{submit(name)}</span></Button
      >
      {@render beside()}
    </div>
    {@render issues("form", fields.issues())}
    {#if failure !== undefined}
      <p role="alert" class="text-destructive">{failure}</p>
    {/if}
  </div>
</form>
