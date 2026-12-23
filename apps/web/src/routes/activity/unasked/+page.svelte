<script lang="ts">
  import { resolve } from "$app/paths";
  import { unaskedSince } from "#lib/activity/activity.remote.ts";
  import ActivityList from "#lib/activity/ActivityList.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import { unaskedToday } from "#lib/activity/unasked.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  const dayStart = $derived(midnight(clock.now));

  // Before the read below, so a change while it loads reads it again.
  afterActivity(() => [unaskedSince(dayStart)]);

  const { subject, rest } = $derived(unaskedToday(await unaskedSince(dayStart)));
</script>

<PageTitle title="Went ahead without asking" />

<PageColumn>
  <div class="grid gap-2">
    <Headline><AgentText text={subject} /> {rest}</Headline>
    <p class="text-sm">
      <a
        href={resolve("/activity")}
        class="text-muted-foreground hover:text-foreground hover:underline max-sm:inline-block max-sm:py-3"
        >All activity</a
      >
    </p>
  </div>

  <ActivityList unasked />
</PageColumn>
