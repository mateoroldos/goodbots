import { Predicate } from "effect";
import { afterActivity, afterBot, afterTries } from "#lib/activity/after-activity.svelte.ts";
import { telegramChannel } from "#lib/channels/channels.remote.ts";
import { listDevices } from "#lib/devices/devices.remote.ts";
import { installModel } from "#lib/models/models.remote.ts";
import { settingsStanding } from "#lib/settings/settings-standing.ts";
import { yourTimezone } from "#lib/time/timezone.remote.ts";
import { listToolSources, listUnreadLines } from "#lib/tools/tools.remote.ts";

/** Reads how each page of Settings stands, and keeps it current. Call it as a component starts. */
export const readStanding = () => {
  afterActivity(() => [installModel(), listDevices(), yourTimezone()]);

  afterTries(() => [listToolSources(), listUnreadLines()]);

  afterBot(() => [telegramChannel()]);

  const model = $derived(installModel().current);
  const timezone = $derived(yourTimezone());

  // A read that is slow, or fails, holds back only its own words: on a phone this is the way to all of them.
  const standing = $derived(
    settingsStanding({
      time: timezone.ready ? { zone: timezone.current } : undefined,
      model: model && {
        ...model,
        isUnanswered: Predicate.isTagged(model.check, "Unanswered"),
      },
      sources: listToolSources().current,
      unread: listUnreadLines().current,
      telegram: telegramChannel().current,
      devices: listDevices().current,
    }),
  );

  return {
    get current() {
      return standing;
    },
  };
};
