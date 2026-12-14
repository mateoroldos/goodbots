import { Cause, Effect } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { HttpRouter, HttpServerResponse } from "effect/http";

/**
 * A defect answers 500 with an `X-Incident-Id` header, and the log holds the cause under the same id,
 * so a person can report what they saw and the owner can find it. Expected failures pass through.
 */
export const layer = HttpRouter.middleware(
  Effect.gen(function* () {
    const random = yield* SecureRandom;

    return (app) =>
      Effect.catchCauseIf(app, Cause.hasDies, (cause) =>
        Effect.gen(function* () {
          const incidentId = `inc_${yield* random.uuidV7()}`;

          yield* Effect.logError("A request failed", cause).pipe(
            Effect.annotateLogs({ incidentId }),
          );

          return HttpServerResponse.empty({
            status: 500,
            headers: { "x-incident-id": incidentId },
          });
        }),
      );
  }),
  { global: true },
);

export * as Incidents from "./incidents.ts";
