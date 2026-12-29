import { command, query } from "$app/server";
import { History } from "@goodbots/core/history";
import { Settings } from "@goodbots/core/settings";
import { Actor } from "@goodbots/domain/activity";
import { error } from "@sveltejs/kit";
import { DateTime, Effect, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

const Zone = Schema.toStandardSchemaV1(Schema.TimeZoneNamedFromString);

const you = Actor.cases.You.make({});

/** The zone `goodbots.yaml` says you are in, if it says one. */
export const yourTimezone = query(() =>
  CoreRuntime.run(
    Effect.map(
      Settings.Service.use((settings) => settings.current),
      ({ timezone }) => timezone && DateTime.zoneToString(timezone),
    ),
  ),
);

export const setTimezone = command(Zone, (timezone) =>
  CoreRuntime.run(
    History.Service.use((history) => history.setTimezone(timezone, you)),
    ({ reason }) => error(409, reason),
  ).then(() => yourTimezone().refresh()),
);

/** Takes the zone your browser is in as yours, when `goodbots.yaml` names none. */
export const learnTimezone = command(Zone, (timezone) =>
  CoreRuntime.run(
    History.Service.use((history) => history.learnTimezone(timezone, you)).pipe(
      // You didn't ask for it, and an agent asks for your zone while there is none.
      Effect.catchTag("SaveRefused", ({ reason }) =>
        Effect.logWarning(`Can't save your browser's time zone: ${reason}`),
      ),
    ),
  ),
);
