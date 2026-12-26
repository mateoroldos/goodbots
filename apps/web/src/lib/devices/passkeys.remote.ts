import { error } from "@sveltejs/kit";
import { command, getRequestEvent, query } from "$app/server";
import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { Passkeys } from "@goodbots/core/passkeys";
import { MadePasskey, PasskeyId } from "@goodbots/domain/passkey";
import { Array, DateTime, Effect, Schema } from "effect";
import { deviceName } from "#lib/devices/device-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";

const { protocol, hostname } = new URL(GOODBOTS_HTTP_ORIGIN);

/** A passkey, as the page shows it. */
export interface PasskeyView {
  readonly id: PasskeyId;
  readonly name: string;
  readonly addedAt: string;
  /** The host it is for, when goodbots is no longer there. */
  readonly elsewhere: string | undefined;
}

/** Your passkeys, or nothing where a browser offers none: plain http. */
export const listPasskeys = query(() =>
  protocol === "https:"
    ? CoreRuntime.run(
        Passkeys.Service.use((passkeys) => passkeys.list).pipe(
          Effect.map(
            Array.map(({ id, name, host, createdAt }): PasskeyView => ({
              id,
              name,
              addedAt: DateTime.formatIso(createdAt),
              elsewhere: host === hostname ? undefined : host,
            })),
          ),
        ),
      )
    : undefined,
);

/** The browser that asks, which `hooks.server.ts` let in. */
const own = () => getRequestEvent().locals.device ?? error(401, "This browser isn't signed in.");

const Start = Schema.TaggedUnion({
  /** What the browser needs to make a passkey. */
  Started: {
    host: Schema.String,
    challenge: Schema.String,
    known: Schema.Array(Schema.String),
  },
  /** This device signed in too long ago to add one. */
  SignInTooOld: {},
});

export const startAddingPasskey = command(() =>
  CoreRuntime.run(
    Passkeys.Service.use((passkeys) => passkeys.startAdding(own())).pipe(
      Effect.map((adding) => Start.cases.Started.make(adding)),
    ),
    () => Start.cases.SignInTooOld.make({}),
  ),
);

/** Adds the passkey the browser made. */
export const addPasskey = command(Schema.toStandardSchemaV1(MadePasskey), async (made) => {
  const name = deviceName(getRequestEvent().request.headers.get("user-agent") ?? "");

  await CoreRuntime.run(
    Passkeys.Service.use((passkeys) => passkeys.add(own(), made, name)),
    () => error(400, "goodbots couldn't check this passkey, so it wasn't added. Try again."),
  );

  await listPasskeys().refresh();
});

/** Removes a passkey, and signs out every device it signed in. */
export const removePasskey = command(Schema.toStandardSchemaV1(PasskeyId), async (passkeyId) => {
  await CoreRuntime.run(Passkeys.Service.use((passkeys) => passkeys.remove(passkeyId)));
  await listPasskeys().refresh();
});
