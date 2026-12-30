<script lang="ts">
  import { resolve } from "$app/paths";
  import type { projectWork } from "#lib/projects/projects.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    failure: Awaited<ReturnType<typeof projectWork>>["failed"][number];
  }

  let { failure }: Props = $props();
</script>

<!-- What to do about it is in its thread, with the reason whole: a provider's own words can be long. -->
<li class="flex items-baseline gap-2.5">
  <span aria-hidden="true" class="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-destructive"
  ></span>
  <p role="status" class="max-w-prose min-w-0 wrap-anywhere">
    <span class="font-medium text-destructive"
      ><AgentText text={failure.agent} /> couldn’t finish in
      <a
        href={resolve("/threads/[threadId]", { threadId: failure.threadId })}
        class="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        ><AgentText text={failure.title} /></a
      ></span
    >
    <span class="line-clamp-2 text-muted-foreground"><AgentText text={failure.why} /></span>
  </p>
</li>
