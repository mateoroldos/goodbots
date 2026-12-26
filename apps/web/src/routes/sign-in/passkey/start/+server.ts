import { json } from "@sveltejs/kit";
import { Passkeys } from "@goodbots/core/passkeys";
import { CoreRuntime } from "#lib/server/runtime.ts";
import type { RequestHandler } from "./$types";

/** What a browser needs to answer with a passkey. Anyone may ask: it says only the host, which they know. */
export const POST: RequestHandler = async () =>
  json(await CoreRuntime.run(Passkeys.Service.use(({ startSignIn }) => startSignIn)));
