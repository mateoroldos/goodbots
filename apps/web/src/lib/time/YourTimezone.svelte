<script lang="ts">
  import { onMount } from "svelte";
  import ChangeTimezone from "#lib/time/ChangeTimezone.svelte";
  import { clock } from "#lib/time/clock.ts";
  import { yourTimezone } from "#lib/time/timezone.remote.ts";
  import { cityOf, offsetOf } from "#lib/time/zones.ts";

  /** How many schedules have a zone already. */
  let { kept }: { kept: number } = $props();

  const zone = $derived(await yourTimezone());

  // Only the browser knows its own: the server's page would say where the server is.
  let here = $state<string>();

  onMount(() => {
    here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  });

  const isElsewhere = $derived(
    zone !== undefined &&
      here !== undefined &&
      offsetOf(here, clock.now) !== offsetOf(zone, clock.now),
  );
</script>

<!-- The zone a time you say to an agent is in. -->
<p
  class="text-sm text-muted-foreground group-has-data-empty/page:mt-4 group-has-data-empty/page:text-center"
>
  {#if zone === undefined}
    goodbots doesn’t know your time zone.
  {:else}
    New schedules go by {cityOf(zone)} time ({offsetOf(zone, clock.now)}).
    {#if isElsewhere && here !== undefined}This browser is on {cityOf(here)} time.{/if}
  {/if}
  {#if here !== undefined}<span class="ms-1"><ChangeTimezone {zone} {here} {kept} /></span>{/if}
</p>
