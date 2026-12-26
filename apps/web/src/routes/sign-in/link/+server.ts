import { error } from "@sveltejs/kit";
import { Devices } from "@goodbots/core/devices";
import { Option, Schema } from "effect";
import { deviceName } from "#lib/devices/device-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";
import type { RequestHandler } from "./$types";

const Link = Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(100)));

/**
 * Signs this browser in with the token of a link, once. Not a remote function: those need a device that is signed in.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
  const link = Schema.decodeUnknownOption(Link)(await request.text());

  if (Option.isNone(link)) {
    error(400, "That isn't a link of goodbots.");
  }

  const { token } = await CoreRuntime.run(
    Devices.Service.use((devices) =>
      devices.signIn(
        link.value,
        deviceName(request.headers.get("user-agent") ?? ""),
        Session.read(cookies),
      ),
    ),
    () => error(401, "This link no longer works."),
  );

  Session.save(cookies, token);

  return new Response(null, { status: 204 });
};
