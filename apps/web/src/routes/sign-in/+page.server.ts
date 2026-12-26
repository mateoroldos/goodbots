import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { Devices } from "@goodbots/core/devices";
import { Passkeys } from "@goodbots/core/passkeys";
import { Effect, Option } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";
import type { PageServerLoad } from "./$types";

const { protocol, hostname } = new URL(GOODBOTS_HTTP_ORIGIN);

/** Whether this browser is signed in already, and whether there is a passkey to sign in with here. */
export const load: PageServerLoad = ({ cookies }) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const passkeys = yield* Passkeys.Service;

      const device = yield* Effect.transposeOption(Option.map(Session.read(cookies), devices.of));
      const all = yield* passkeys.list;

      return {
        isSignedIn: Option.isSome(Option.flatten(device)),
        hasPasskey: protocol === "https:" && all.some(({ host }) => host === hostname),
      };
    }),
  );
