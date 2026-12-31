<script lang="ts">
  import { resolve } from "$app/paths";
  import { unaskedSince } from "#lib/activity/activity.remote.ts";
  import ActivityList from "#lib/activity/ActivityList.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import { unaskedToday } from "#lib/activity/unasked.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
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
<PageBar
  title="Went ahead without asking"
  parents={[{ title: "Activity", href: resolve("/activity") }]}
/>

<PageColumn>
  <Headline><AgentText text={subject} /> {rest}</Headline>

  <ActivityList unasked />
</PageColumn>
