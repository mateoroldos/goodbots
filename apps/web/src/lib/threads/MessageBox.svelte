<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import ArrowUpIcon from "phosphor-svelte/lib/ArrowUpIcon";
  import type { RemoteForm } from "$app/server";
  import { navigating, page } from "$app/state";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { attempt, unreached } from "#lib/attempt.ts";
  import { nextMessageId } from "#lib/threads/message-id.ts";
  import AddedFiles from "#lib/files/AddedFiles.svelte";
  import AddFiles from "#lib/files/AddFiles.svelte";
  import { pastedFiles } from "#lib/files/pasted-files.ts";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";
  import type { Unsent } from "#lib/threads/unsent.svelte.ts";
  import { onBack } from "#lib/page/offline.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    /** The form that sends it. */
    form: Omit<
      RemoteForm<{ messageId: string; text: string; files?: Array<string> }, unknown>,
      "for"
    >;
    draft: Unsent;
    /** Whom it is for. */
    agentId: string | undefined;
    label: string;
    placeholder: string;
    /** Whether you can type as the page opens. */
    autofocus?: boolean;
    /** The hidden fields it is sent with. */
    children: Snippet;
    /** What you choose for it, under the text. Without it, the box is one line. */
    under?: Snippet | undefined;
    /** What you choose for it, before the text of a box of one line. */
    before?: Snippet | undefined;
    /** What takes Send's place until you write, then stands beside it. */
    beside?: Snippet | undefined;
    /** Runs once it is sent, unless you left meanwhile. */
    onsent?: () => void | Promise<void>;
  }

  let {
    form,
    draft,
    agentId,
    label,
    placeholder,
    autofocus = false,
    children,
    under,
    before,
    beside,
    onsent,
  }: Props = $props();

  const { isEmpty, files } = $derived(draft);

  let failure = $state<string>();
  let isDropping = $state(false);

  let box = $state<HTMLElement | null>(null);

  /** Whether the words of a box of one line took a second one, until you empty it. */
  let isLong = $state(false);

  $effect(() => {
    if ((form.fields.text.value() ?? "") === "") {
      isLong = false;
    } else if (box && box.scrollHeight > 3 * Number.parseFloat(getComputedStyle(box).lineHeight)) {
      // One line and the space around it take two and a half.
      isLong = true;
    }
  });

  /** What to do about a send that failed. */
  const again = "Send again";

  // The words are still here, to send now.
  onBack(() => {
    if (failure === unreached(again)) {
      failure = undefined;
    }
  });

  const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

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

<!-- A file dropped anywhere on the page is for this box: the browser would open it and leave the page. -->
<svelte:window
  ondragover={(event) => {
    if (holdsFiles(event)) {
      event.preventDefault();
      isDropping = true;
    }
  }}
  ondragleave={({ relatedTarget }) => {
    // To nothing: out of the window.
    if (relatedTarget === null) {
      isDropping = false;
    }
  }}
  ondrop={(event) => {
    if (holdsFiles(event)) {
      event.preventDefault();
      isDropping = false;
      void files.add([...(event.dataTransfer?.files ?? [])], agentId);
    }
  }}
/>

<form
  {...form.enhance(async (sending) => {
    if (isEmpty || files.isAdding) {
      return;
    }

    failure = undefined;

    const from = page.url.pathname;

    // A send that fails stays here to send again, where Kit would otherwise replace the page with its error page.
    failure = await attempt(async () => {
      const isSent = await draft.send(() => sending.submit());

      // The box can stay while you go to another tab of its project.
      if (
        isSent &&
        sending.element.isConnected &&
        page.url.pathname === from &&
        navigating.to === null
      ) {
        // Send can go with the words it sent.
        sending.element.querySelector("textarea")?.focus();
        await onsent?.();
      }
    }, again);
  })}
  class="grid grid-cols-1 gap-2"
>
  <input {...form.fields.messageId.as("hidden", draft.messageId)} />
  {#each files.all as { key, id }, at (key)}
    {#if id !== undefined}
      <input {...form.fields.files[at]?.as("hidden", id)} />
    {/if}
  {/each}
  {@render children()}

  <div
    class={[
      "@container relative rounded-xl border bg-background shadow-sm transition-colors focus-within:border-ring dark:bg-input/30",
      isDropping && "border-ring",
    ]}
  >
    {#if isDropping}
      <p
        class="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-xl bg-background text-sm text-muted-foreground"
      >
        Drop to add
      </p>
    {/if}
    {#if files.all.length > 0}
      <AddedFiles {files} ontakenoff={() => form.element?.querySelector("textarea")?.focus()} />
    {/if}
    <!-- One line. Where that leaves the text no room, it has a row of its own, over the rest: on a phone once it is
         long, and at once with large text. -->
    <div class={[!under && "flex flex-wrap items-end"]}>
      {#if !under}
        <div class="flex items-center py-2 pl-2">
          <AddFiles {files} {agentId} />{@render before?.()}
        </div>
      {/if}
      <Textarea
        {...form.fields.text.as("text")}
        aria-label={label}
        {placeholder}
        rows={1}
        bind:ref={box}
        class={[
          // Square, as Firefox draws the round corners of a ring that has no width.
          "max-h-80 min-w-0 resize-none rounded-none border-0 bg-transparent px-4 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent placeholder:truncate",
          under
            ? "pt-4 md:text-base"
            : "min-h-0 w-auto flex-1 pl-2 py-3.5 @max-[17rem]:order-first @max-[17rem]:basis-full @max-[17rem]:pl-4 max-md:py-4.5",
          !under && isLong && "@max-lg:order-first @max-lg:basis-full @max-lg:pl-4 max-md:pb-1",
        ]}
        required={files.all.length === 0}
        autocomplete="off"
        {autofocus}
        onpaste={(event) => {
          const pasted = event.clipboardData ? pastedFiles(event.clipboardData) : [];

          if (pasted.length > 0) {
            event.preventDefault();
            void files.add(pasted, agentId);
          }
        }}
        onkeydown={(event) =>
          sendOnEnter(event, {
            form: event.currentTarget.form,
            canSend: !isEmpty && !files.isAdding && form.pending === 0,
          })}
      />

      <div class={["flex items-center gap-1 p-2", !under && "ml-auto"]}>
        {#if under}<AddFiles {files} {agentId} />{/if}
        {@render under?.()}

        <div class="ml-auto flex items-center gap-2">
          {@render beside?.()}
          {#if !beside || !isEmpty}
            <!-- Filled once there is something to send. -->
            <WorkButton
              type="submit"
              size="icon"
              variant={isEmpty ? "secondary" : "default"}
              class="rounded-full max-md:size-11"
              aria-label="Send"
              isWorking={form.pending > 0}
              isBlocked={files.isAdding}
              ><ArrowUpIcon aria-hidden="true" weight="bold" /></WorkButton
            >
          {/if}
        </div>
      </div>
    </div>
  </div>

  {#each files.refused as why, at (at)}
    <p role="alert" class="text-sm wrap-anywhere text-destructive">{why}</p>
  {/each}
  {#each form.fields.allIssues() ?? [] as { message }, index (index)}
    <p class="text-sm text-destructive">{message}</p>
  {/each}
  {#if failure !== undefined}
    <p role="alert" class="text-sm text-destructive">{failure}</p>
  {/if}
</form>
