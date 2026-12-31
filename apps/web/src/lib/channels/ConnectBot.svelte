<script lang="ts">
  import Failure from "#lib/page/Failure.svelte";
  import ArrowSquareOutIcon from "phosphor-svelte/lib/ArrowSquareOutIcon";
  import { tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { attempt } from "#lib/attempt.ts";
  import { connectBot } from "#lib/channels/channels.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    /** Whether you have none yet, so making one comes first. */
    isFirst: boolean;
  }

  let { isFirst }: Props = $props();

  const id = $props.id();

  const { _reply: reply } = connectBot.fields;
  const isConnecting = $derived(connectBot.pending > 0);

  let failure = $state<string>();
</script>

<div class="grid gap-4 text-sm">
  {#if isFirst}
    <p class="max-w-prose text-muted-foreground">
      You make a bot in Telegram, in a chat named BotFather. Send it <code
        class="font-mono text-foreground">/newbot</code
      >, then a name, then a username that ends in “bot”.
    </p>
  {/if}
  <Button
    variant="outline"
    class="justify-self-start"
    href="https://t.me/BotFather?text={isFirst ? '%2Fnewbot' : '%2Ftoken'}"
    target="_blank"
    rel="external noopener noreferrer"
    >Open BotFather <ArrowSquareOutIcon aria-hidden="true" /></Button
  >

  <form
    {...connectBot.enhance(async ({ element, submit }) => {
      failure = undefined;
      failure = await attempt(async () => {
        if (await submit()) {
          element.reset();
        } else {
          await tick();
          element.querySelector("input")?.select();
        }
      }, "Paste it again");
    })}
    class="grid gap-2"
  >
    <Label for="{id}-reply">Paste BotFather's answer</Label>
    <div class="flex gap-2">
      <!-- Pasting is all there is to do, so it is sent at once. -->
      <Input
        id="{id}-reply"
        {...reply.as("text")}
        autocomplete="off"
        spellcheck="false"
        required
        readonly={isConnecting}
        aria-describedby="{id}-note"
        class="font-mono"
        onpaste={({ currentTarget }) => void tick().then(() => currentTarget.form?.requestSubmit())}
      />
      <WorkButton type="submit" variant="outline" isWorking={isConnecting} isSaid
        >Connect</WorkButton
      >
    </div>
    <p id="{id}-note" role="status" class="text-xs text-muted-foreground">
      {isConnecting
        ? "Asking Telegram whose bot it is…"
        : "Paste the whole message: goodbots finds the token in it, and keeps it where goodbots runs."}
    </p>
    {#if !isConnecting}<Failure why={failure} issues={reply.issues()} />{/if}
  </form>
</div>
