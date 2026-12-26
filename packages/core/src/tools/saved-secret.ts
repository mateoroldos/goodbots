import type { SecretFault, SecretName } from "@goodbots/domain/secret";
import { isReservedKey } from "@goodbots/domain/secret";
import { Config, Effect, Option } from "effect";

/** The secret saved as `name` for a tool, as it is now, or why there is none to use. */
export const named = (name: SecretName) =>
  isReservedKey(name)
    ? Effect.fail<SecretFault>({ name, why: "reserved" })
    : Config.option(Config.Redacted(name)).pipe(
        Effect.mapError((): SecretFault => ({ name, why: "unreadable" })),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail<SecretFault>({ name, why: "missing" }),
            onSome: Effect.succeed,
          }),
        ),
      );

export * as SavedSecret from "./saved-secret.ts";
