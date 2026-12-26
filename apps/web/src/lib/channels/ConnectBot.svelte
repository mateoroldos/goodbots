<script lang="ts">
  import ArrowSquareOutIcon from "phosphor-svelte/lib/ArrowSquareOutIcon";
  import { tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { attempt } from "#lib/attempt.ts";
  import { connectBot } from "#lib/channels/channels.remote.ts";
  import CommandLine from "#lib/models/CommandLine.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";

  interface Props {
    /** Whether you have none yet, so making one comes first. */
    isFirst: boolean;
    /** The command that saves the token, when this page doesn't take it. */
    saveCommand: string | undefined;
  }

  let { isFirst, saveCommand }: Props = $props();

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
    class="justify-self-start max-sm:h-11"
    href="https://t.me/BotFather?text={isFirst ? '%2Fnewbot' : '%2Ftoken'}"
    target="_blank"
    rel="external noopener noreferrer"
    >Open BotFather <ArrowSquareOutIcon aria-hidden="true" /></Button
  >

  {#if saveCommand === undefined}
    <form
      {...connectBot.enhance(async ({ element, submit }) => {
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
          class="font-mono max-sm:h-11"
          onpaste={({ currentTarget }) =>
            void tick().then(() => currentTarget.form?.requestSubmit())}
        />
        <Button
          type="submit"
          variant="outline"
          class="aria-disabled:opacity-50 max-sm:h-11"
          aria-disabled={isConnecting}>Connect</Button
        >
      </div>
      <p id="{id}-note" role="status" class="text-xs text-muted-foreground">
        {isConnecting
          ? "Asking Telegram whose bot it is…"
          : "Paste the whole message: goodbots finds the token in it, and keeps it on this machine."}
      </p>
      <div role="alert" class="text-destructive empty:hidden">
        {#if !isConnecting}{#each reply.issues() ?? [] as { message } (message)}<p>
              <ProblemText why={message} fix={undefined} />
            </p>{/each}{#if failure !== undefined}<p>{failure}</p>{/if}{/if}
      </div>
    </form>
  {:else}
    <p class="max-w-prose text-muted-foreground">
      The token never goes through your network, so this page doesn't take it. On the machine
      goodbots runs on, run this, paste BotFather's answer, then press Enter and Ctrl D. goodbots
      connects by itself.
    </p>
    <CommandLine command={saveCommand} />
  {/if}
</div>
