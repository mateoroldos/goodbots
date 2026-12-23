<script lang="ts">
  import { Schema } from "effect";
  import { hydratable } from "svelte";
  import { Face } from "@goodbots/domain/face";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { createAgent } from "#lib/agents/agents.remote.ts";
  import { shuffled } from "#lib/agents/face-choices.ts";
  import FaceMaker from "#lib/agents/FaceMaker.svelte";
  import { attempt } from "#lib/attempt.ts";

  // Of this page alone, so what you typed goes when you leave it.
  const creating = createAgent.for("new");
  const { fields } = creating;

  const isFace = Schema.is(Face);

  const id = $props.id();

  // The server's choice, so the page the browser takes over shows the same one. Without JavaScript a refused form comes
  // back with the face it was sent with.
  let face = $state.raw(
    hydratable("new-agent-face", () => {
      const sent = fields.face.value();

      return isFace(sent) ? sent : shuffled();
    }),
  );

  let failure = $state<string>();

  const name = $derived((fields.name.value() ?? "").trim());

  const example =
    "You are my personal agent. You help plan trips, keep projects moving and draft messages.\n\nAnswer in the language you are written to. Be brief: a few sentences, unless asked for more.";
</script>

{#snippet issues(of: string, found: ReadonlyArray<{ message: string }> | undefined)}
  <div id="{id}-{of}-issues" role="alert" class="text-sm text-destructive empty:hidden">
    {#each found ?? [] as { message } (message)}<p>{message}</p>{/each}
  </div>
{/snippet}

<form
  {...creating.enhance(async (sending) => {
    failure = undefined;

    // What fails stays here to send again, where Kit would otherwise replace the page with its error page.
    failure = await attempt(async () => {
      const isCreated = await sending.submit();

      if (!isCreated) {
        sending.element.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      }
    }, "Create it again");
  })}
  class="grid grid-cols-1 gap-x-6 gap-y-5 text-sm sm:grid-cols-[11.5rem_minmax(0,1fr)]"
>
  <FaceMaker bind:face />
  <input {...fields.face.kind.as("hidden", face.kind)} />
  <input {...fields.face.skin.as("hidden", face.skin)} />
  <input {...fields.face.tee.as("hidden", face.tee)} />
  <input {...fields.face.background.as("hidden", face.background)} />
  {#if face.head}<input {...fields.face.head.as("hidden", face.head)} />{/if}
  {#if face.eyes}<input {...fields.face.eyes.as("hidden", face.eyes)} />{/if}
  {#if face.face}<input {...fields.face.face.as("hidden", face.face)} />{/if}
  {#if face.clothes}<input {...fields.face.clothes.as("hidden", face.clothes)} />{/if}

  <div class="grid gap-4">
    <div class="grid gap-1.5">
      <Label for="{id}-name" class="font-normal text-muted-foreground">Name</Label>
      <Input
        id="{id}-name"
        {...fields.name.as("text")}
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
        {...fields.instructions.as("text", example)}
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
        aria-disabled={creating.pending > 0}
        onclick={(event) => {
          if (creating.pending > 0) {
            event.preventDefault();
          }
        }}
        ><span class="truncate"
          >{creating.pending > 0 ? "Creating" : "Create"} {name || "agent"}</span
        ></Button
      >
      <span class="shrink-0 text-xs text-muted-foreground">You can change all of this later.</span>
    </div>
    {@render issues("form", fields.issues())}
    {#if failure !== undefined}
      <p role="alert" class="text-destructive">{failure}</p>
    {/if}
  </div>
</form>
