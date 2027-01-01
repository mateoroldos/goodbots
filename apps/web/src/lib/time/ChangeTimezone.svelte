<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
  } from "@goodbots/ui/ui/dialog";
  import { Input } from "@goodbots/ui/ui/input";
  import { attempt } from "#lib/attempt.ts";
  import { matching } from "#lib/memory/find.ts";
  import { clock } from "#lib/time/clock.ts";
  import { setTimezone } from "#lib/time/timezone.remote.ts";
  import { cityOf, isSameZone, timeIn, zonesFrom } from "#lib/time/zones.ts";
  import Failure from "#lib/page/Failure.svelte";

  interface Props {
    /** Yours, when goodbots knows it. */
    zone: string | undefined;
    /** The one this browser is in. */
    here: string;
    /** How many schedules keep the zone they have. */
    kept: number;
  }

  let { zone, here, kept }: Props = $props();

  let open = $state(false);
  let words = $state("");
  let failure = $state<string>();

  const zones = $derived(zonesFrom(zone, here));
  const found = $derived(matching(zones, words));

  /** What stands beside its city: that it is yours or this browser's, else its whole name. */
  const noteOf = (one: string) => {
    if (one === zone) {
      return isSameZone(one, here) ? "Now, and this browser" : "Now";
    }

    return one === here ? "This browser" : one;
  };

  async function choose(chosen: string) {
    failure = undefined;
    failure = await attempt(() => setTimezone(chosen), "Choose it again");

    if (failure === undefined) {
      open = false;
    }
  }
</script>

<Dialog
  bind:open
  onOpenChange={(isOpen) => {
    if (!isOpen) {
      words = "";
      failure = undefined;
    }
  }}
>
  <DialogTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="link"
        class="relative h-auto min-h-0 p-0 text-foreground underline after:absolute after:-inset-3"
        aria-label={zone === undefined ? "Set your time zone" : "Change your time zone"}
        >{zone === undefined ? "Set it" : "Change"}</Button
      >
    {/snippet}
  </DialogTrigger>

  <DialogContent
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
  >
    <DialogHeader>
      <DialogTitle>Your time zone</DialogTitle>
      <DialogDescription>
        New schedules go by it.
        {#if kept === 1}The one you have keeps the zone it was made in.
        {:else if kept > 1}The {kept} you have keep the zone they were made in.{/if}
      </DialogDescription>
    </DialogHeader>

    <Input
      type="search"
      aria-label="Find a city or zone"
      placeholder="Find a city or zone"
      bind:value={words}
    />

    <Failure why={failure} />

    <ul aria-label="Time zones" class="-mx-2 h-72 overflow-y-auto overscroll-contain">
      {#each found as { zone: one } (one)}
        <li>
          <button
            type="button"
            aria-current={one === zone ? "true" : undefined}
            class="flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current]:bg-muted aria-[current]:font-medium max-md:min-h-11 max-md:items-center"
            onclick={() => choose(one)}
          >
            <span class="truncate">{cityOf(one)}</span>
            <span class="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground"
              >{noteOf(one)}</span
            >
            <span class="text-muted-foreground tabular-nums">{timeIn(one, clock.now)}</span>
          </button>
        </li>
      {:else}
        <li class="px-2 py-1.5 text-muted-foreground">No zone has “{words.trim()}”</li>
      {/each}
    </ul>
  </DialogContent>
</Dialog>
