import { error } from "@sveltejs/kit";
import { Passkeys } from "@goodbots/core/passkeys";
import { SignedAnswer } from "@goodbots/domain/passkey";
import { Option, Schema } from "effect";
import { deviceName } from "#lib/devices/device-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";
import type { RequestHandler } from "./$types";

const Answer = Schema.fromJsonString(SignedAnswer);

/** Signs this browser in with a passkey's answer, as `sign-in/link` does with a link. */
export const POST: RequestHandler = async ({ request, cookies }) => {
  const answer = Schema.decodeUnknownOption(Answer)(await request.text());

  if (Option.isNone(answer)) {
    error(400, "That isn't a passkey's answer.");
  }

  const { token } = await CoreRuntime.run(
    Passkeys.Service.use((passkeys) =>
      passkeys.signIn(
        answer.value,
        deviceName(request.headers.get("user-agent") ?? ""),
        Session.read(cookies),
      ),
    ),
    () => error(401, "goodbots doesn't know this passkey."),
  );

  Session.save(cookies, token);

  return new Response(null, { status: 204 });
};
