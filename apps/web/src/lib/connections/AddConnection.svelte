<script lang="ts">
  import { tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from "@goodbots/ui/ui/dialog";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { page } from "$app/state";
  import { attempt } from "#lib/attempt.ts";
  import { knownServices } from "#lib/connections/known-services.ts";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { returnAddress } from "#lib/connections/return-address.ts";
  import { addConnection } from "#lib/tools/tools.remote.ts";

  interface Props {
    open: boolean;
    /** Runs once the connection `id` is on the page, to give it the focus. */
    onAdded: (id: string) => void;
  }

  let { open = $bindable(), onAdded }: Props = $props();

  const id = $props.id();

  let failure = $state<string>();
  let added = $state<string>();

  /** Whether what you chose gave no name that is free. */
  let asksName = $state(false);

  const { fields } = addConnection;
  const first = knownServices[0]?.id ?? "";
  const chosen = $derived(fields.service.value() || first);
  const known = $derived(knownServices.find(({ id }) => id === chosen));
  const isAdding = $derived(addConnection.pending > 0);
</script>

{#snippet issues(of: string, found: ReadonlyArray<{ message: string }> | undefined)}
  <div id="{id}-{of}-issues" role="alert" class="text-sm text-destructive empty:hidden">
    {#each found ?? [] as { message } (message)}<p>
        <ProblemText why={message} fix={undefined} />
      </p>{/each}
  </div>
{/snippet}

<!-- A dialog you dismiss forgets what you typed and the errors it showed. -->
<Dialog
  bind:open
  onOpenChange={(isOpen) => {
    if (!isOpen) {
      addConnection.element?.reset();
      failure = undefined;
      asksName = false;
    }
  }}
>
  <!-- Enters at 200ms and leaves at 150ms, easing out; reduced motion keeps the fade and drops the zoom. -->
  <DialogContent
    showCloseButton={false}
    onCloseAutoFocus={(event) => {
      if (added !== undefined) {
        event.preventDefault();
        onAdded(added);
        added = undefined;
      }
    }}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
  >
    <form
      {...addConnection.enhance(async ({ element, submit }) => {
        failure = await attempt(async () => {
          if (await submit()) {
            added = addConnection.result?.connectionId;
            open = false;
          } else {
            asksName ||= (fields.name.issues() ?? []).length > 0;
            await tick();
            element.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
          }
        }, "Add it again");
      })}
      class="grid gap-4"
    >
      <DialogHeader>
        <DialogTitle>Add a connection</DialogTitle>
        <DialogDescription>
          Your agents get its tools, and your rules say when they ask first.
        </DialogDescription>
      </DialogHeader>

      <div class="grid gap-2">
        <Label for="{id}-service">Service</Label>
        <NativeSelect
          id="{id}-service"
          class="w-full"
          {...fields.service.as("select", first)}
          onchange={() => (asksName = false)}
        >
          {#each knownServices as { id, title } (id)}
            <NativeSelectOption value={id}>{title}</NativeSelectOption>
          {/each}
          <NativeSelectOption value="other">Another one, by its address</NativeSelectOption>
        </NativeSelect>
        {#if known?.note}<p class="text-xs text-muted-foreground">{known.note}</p>{/if}
      </div>

      {#if known === undefined}
        <div class="grid gap-2">
          <Label for="{id}-url">Address</Label>
          <Input
            id="{id}-url"
            {...fields.url.as("url")}
            placeholder="https://notes.example/mcp"
            autocomplete="off"
            required
            aria-describedby="{id}-url-issues"
            oninput={() => (asksName = false)}
          />
          {@render issues("url", fields.url.issues())}
        </div>
      {:else if known.signsIn.by === "token"}
        <p class="text-sm text-muted-foreground">
          It needs a token you <a
            href={known.signsIn.madeAt}
            target="_blank"
            rel="external noopener noreferrer"
            class="text-foreground underline underline-offset-4">make on {known.title}</a
          >. Once you add it, this page shows how to save the token.
        </p>
      {:else if known.signsIn.by === "client"}
        <div class="grid gap-2">
          <p class="text-sm text-muted-foreground">
            Google needs you to make an app of your own first. Follow <a
              href={known.signsIn.guide}
              target="_blank"
              rel="external noopener noreferrer"
              class="text-foreground underline underline-offset-4">its guide</a
            >, choose Web application, and give it this redirect address:
          </p>
          <code class="font-mono text-xs break-all select-all">{returnAddress(page.url)}</code>
          <Label for="{id}-client" class="mt-2">Client ID</Label>
          <Input
            id="{id}-client"
            {...fields.clientId.as("text")}
            placeholder="123.apps.googleusercontent.com"
            autocapitalize="none"
            autocomplete="off"
            spellcheck="false"
            required
            aria-describedby="{id}-client-help {id}-client-issues"
          />
          <p id="{id}-client-help" class="text-xs text-muted-foreground">
            Not its secret. Once you add it, this page shows how to save that.
          </p>
          {@render issues("client", fields.clientId.issues())}
        </div>
      {/if}

      {#if asksName}
        <div class="grid gap-2">
          <Label for="{id}-name">Name</Label>
          <Input
            id="{id}-name"
            {...fields.name.as("text")}
            placeholder="linear"
            autocapitalize="none"
            autocomplete="off"
            spellcheck="false"
            required
            aria-describedby="{id}-name-help {id}-name-issues"
          />
          <p id="{id}-name-help" class="text-xs text-muted-foreground">
            Its tools' names start with it, as in <code class="font-mono">linear__create_issue</code
            >.
          </p>
          {@render issues("name", fields.name.issues())}
        </div>
      {/if}

      <div class="grid gap-2">
        {@render issues("form", fields.issues())}
        {#if failure !== undefined}
          <p role="alert" class="text-sm text-destructive">
            <ProblemText why={failure} fix={undefined} />
          </p>
        {/if}
      </div>

      <DialogFooter>
        <DialogClose>
          {#snippet child({ props })}
            <Button variant="outline" {...props}>Cancel</Button>
          {/snippet}
        </DialogClose>
        <!-- It waits with `aria-disabled`: `disabled` would drop the focus a failed send needs to try again. -->
        <Button
          type="submit"
          class="aria-disabled:opacity-50"
          aria-disabled={isAdding}
          onclick={(event) => {
            if (isAdding) {
              event.preventDefault();
            }
          }}>{isAdding ? "Adding" : "Add"}</Button
        >
      </DialogFooter>
    </form>
  </DialogContent>
</Dialog>
