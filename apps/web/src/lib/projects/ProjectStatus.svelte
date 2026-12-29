<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { afterTurns } from "#lib/activity/after-activity.svelte.ts";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import CorrectButton from "#lib/outside/CorrectButton.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import { aboutStatus, checkStatus } from "#lib/projects/projects.remote.ts";
  import type { getProject } from "#lib/projects/projects.remote.ts";
  import { endedWords, unheardWords } from "#lib/projects/status-words.ts";
  import { dateWords } from "#lib/schedules/schedule-words.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";
  import { clock } from "#lib/time/clock.ts";
  import CallTitle from "#lib/tools/CallTitle.svelte";

  interface Props {
    project: Awaited<ReturnType<typeof getProject>>;
    /** Whether it has a thread, so it isn't new any more. */
    hasThread: boolean;
    /** The status itself, for the page to give it the focus. */
    headline: HTMLElement | undefined;
  }

  let { project, hasThread, headline = $bindable() }: Props = $props();

  // Before the read below, so a change while it loads reads it again. A turn that ends has no activity.
  afterTurns(() => [aboutStatus(project.id)]);

  const about = $derived(await aboutStatus(project.id));
  const { written, saidAgain, unheard } = $derived(about);
  const words = $derived(unheard && unheardWords(unheard));
  const ended = $derived(endedWords(about.ended));

  /** Opens a message to the agent that wrote it, in its thread, or in a new one when it was written in none. */
  async function correct() {
    const threadId = written?.thread?.id;

    if (threadId === undefined) {
      await goto(resolve(`/threads/new?projectId=${project.id}`));

      return;
    }

    await goto(resolve("/threads/[threadId]", { threadId }));

    const { form, unsent } = unsentReply(threadId);

    if (unsent.isEmpty) {
      form.fields.text.set("About the project’s status: ");
    }

    form.element?.querySelector("textarea")?.focus();
  }
</script>

<div class="grid grid-cols-1 gap-3">
  <!-- Grey while the turn that heard your answer may still say more, or was cut off, as the words under it tell. -->
  <Headline bind:ref={headline}
    ><span class={[unheard?.isOpen && "text-muted-foreground"]}
      >{#if written === undefined && hasThread}No status yet.{:else}<AgentText
          text={project.status}
        />{/if}</span
    ></Headline
  >
  {#if written}
    <div class="flex flex-wrap items-center gap-x-2.5 text-sm text-muted-foreground max-sm:gap-y-1">
      <p class="flex min-w-0 items-start gap-2">
        <AgentFace agent={{ name: written.who, face: written.face }} class="size-5 rounded-md" />
        <span class="min-w-0 wrap-anywhere"
          ><span class="font-medium text-foreground"><AgentText text={written.who} /></span>,
          <time datetime={written.at}>{dateWords(written.at, clock.now)}</time>{#if written.thread},
            in <a
              href={resolve("/threads/[threadId]", { threadId: written.thread.id })}
              class="rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              ><AgentText text={written.thread.title} /></a
            >{/if}{#if saidAgain}. Said again{#if saidAgain.who !== written.who}
              by <AgentText text={saidAgain.who} />{/if}
            <time datetime={saidAgain.at}>{dateWords(saidAgain.at, clock.now)}</time>{/if}</span
        >
      </p>
      <button
        type="button"
        class="rounded-sm font-medium underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:min-h-11"
        onclick={correct}>Not right?</button
      >
    </div>
  {/if}
  <p role="status" class={["text-sm text-muted-foreground", !unheard && !ended && "hidden"]}>
    {#if unheard && words}<span class={[unheard.isOpen && "font-medium text-foreground"]}
        >{words.before} <CallTitle call={unheard.call} />. {words.after}</span
      >{/if}
    {ended}
  </p>
  {#if project.outside}
    <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span role="status" class="empty:hidden">{project.isChecked ? "Checked by you" : ""}</span>
      {#if !project.isChecked}<OutsideBadge outside={project.outside} />{/if}
      <CorrectButton
        text={project.status}
        isChecked={project.isChecked}
        onpress={async (isCorrect) => {
          await checkStatus({ projectId: project.id, status: project.storedStatus, isCorrect });
        }}
      />
    </div>
  {/if}
</div>
