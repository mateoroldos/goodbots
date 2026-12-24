<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import ArrowUpIcon from "phosphor-svelte/lib/ArrowUpIcon";
  import type { RemoteForm } from "$app/server";
  import { navigating } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { attempt } from "#lib/attempt.ts";
  import { nextMessageId } from "#lib/threads/message-id.ts";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";
  import type { Unsent } from "#lib/threads/unsent.svelte.ts";

  interface Props {
    /** The form that sends it. */
    form: Omit<RemoteForm<{ messageId: string; text: string }, unknown>, "for">;
    draft: Unsent;
    label: string;
    placeholder: string;
    /** Whether you can type as the page opens. */
    autofocus?: boolean;
    /** The hidden fields it is sent with. */
    children: Snippet;
    /** What you choose for it, under the text. Without it, the box is one line. */
    under?: Snippet;
    /** What takes Send's place until you write, then stands beside it. */
    beside?: Snippet | undefined;
    /** Runs once it is sent, unless you left meanwhile. */
    onsent?: () => void | Promise<void>;
  }

  let {
    form,
    draft,
    label,
    placeholder,
    autofocus = false,
    children,
    under,
    beside,
    onsent,
  }: Props = $props();

  const isEmpty = $derived((form.fields.text.value() ?? "").trim() === "");

  let failure = $state<string>();

  // What you write before the page's scripts load is only in the box: the form hears no key until then. The box has
  // `autocomplete="off"`, or on Back the browser fills it with words you may have sent since. Words other than the
  // draft's are another message, so they get an id of their own.
  onMount(() => {
    const early = form.element?.querySelector("textarea")?.value;

    if (early && early !== form.fields.text.value()) {
      draft.messageId = nextMessageId();
      form.fields.text.set(early);
    }
  });
</script>

<form
  {...form.enhance(async (sending) => {
    if (isEmpty) {
      return;
    }

    failure = undefined;

    // A send that fails stays here to send again, where Kit would otherwise replace the page with its error page.
    failure = await attempt(async () => {
      const isSent = await draft.send(() => sending.submit());

      if (isSent && sending.element.isConnected && navigating.to === null) {
        // Send can go with the words it sent.
        sending.element.querySelector("textarea")?.focus();
        await onsent?.();
      }
    }, "Send again");
  })}
  class="grid grid-cols-1 gap-2"
>
  <input {...form.fields.messageId.as("hidden", draft.messageId)} />
  {@render children()}

  <div
    class={[
      "rounded-xl border bg-background shadow-sm transition-colors focus-within:border-ring dark:bg-input/30",
      !under && "flex items-end",
    ]}
  >
    <Textarea
      {...form.fields.text.as("text")}
      aria-label={label}
      {placeholder}
      rows={1}
      class={[
        "max-h-80 min-w-0 resize-none border-0 bg-transparent px-4 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent placeholder:truncate",
        under ? "pt-4 md:text-base" : "min-h-0 flex-1 py-3.5",
      ]}
      required
      autocomplete="off"
      {autofocus}
      onkeydown={(event) =>
        sendOnEnter(event, {
          form: event.currentTarget.form,
          canSend: !isEmpty && form.pending === 0,
        })}
    />

    <div class="flex items-center gap-1 p-2">
      {@render under?.()}

      <div class="ml-auto flex items-center gap-2">
        {@render beside?.()}
        {#if !beside || !isEmpty}
          <!-- Filled once there is something to send. It waits with `aria-disabled`: `disabled` would drop the focus a
             failed send needs to try again. -->
          <Button
            type="submit"
            size="icon"
            variant={isEmpty ? "secondary" : "default"}
            class="rounded-full aria-disabled:opacity-50 max-md:size-11"
            aria-label="Send"
            aria-disabled={form.pending > 0}
            onclick={(event) => {
              if (form.pending > 0) {
                event.preventDefault();
              }
            }}><ArrowUpIcon aria-hidden="true" weight="bold" /></Button
          >
        {/if}
      </div>
    </div>
  </div>

  {#each form.fields.allIssues() ?? [] as { message }, index (index)}
    <p class="text-sm text-destructive">{message}</p>
  {/each}
  {#if failure !== undefined}
    <p role="alert" class="text-sm text-destructive">{failure}</p>
  {/if}
</form>
