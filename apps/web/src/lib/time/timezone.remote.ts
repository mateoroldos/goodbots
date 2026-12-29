import { command } from "$app/server";
import { History } from "@goodbots/core/history";
import { Actor } from "@goodbots/domain/activity";
import { Effect, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";

const Zone = Schema.toStandardSchemaV1(Schema.TimeZoneNamedFromString);

/** Takes the zone your browser is in as yours, when `goodbots.yaml` names none. */
export const learnTimezone = command(Zone, (timezone) =>
  CoreRuntime.run(
    History.Service.use((history) =>
      history.learnTimezone(timezone, Actor.cases.You.make({})),
    ).pipe(
      // You didn't ask for it, and an agent asks for your zone while there is none.
      Effect.catchTag("SaveRefused", ({ reason }) =>
        Effect.logWarning(`Can't save your browser's time zone: ${reason}`),
      ),
    ),
  ),
);
