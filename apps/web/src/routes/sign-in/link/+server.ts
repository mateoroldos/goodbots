import { error } from "@sveltejs/kit";
import { Devices } from "@goodbots/core/devices";
import { Effect, Option, Schema } from "effect";
import { deviceName } from "#lib/devices/device-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Session } from "#lib/server/session.ts";
import type { RequestHandler } from "./$types";

const Link = Schema.RedactedFromValue(Schema.String.check(Schema.isMaxLength(100)));

/**
 * Signs this browser in with the token of a link, once. Not a remote function: those need a device that is signed in.
 * On a browser that is, it takes the place of the device it was, so one browser is one device.
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
  const link = Schema.decodeUnknownOption(Link)(await request.text());

  if (Option.isNone(link)) {
    error(400, "That isn't a link of goodbots.");
  }

  const token = await CoreRuntime.run(
    Effect.gen(function* () {
      const devices = yield* Devices.Service;

      const before = yield* Effect.transposeOption(Option.map(Session.read(cookies), devices.of));

      const { token } = yield* devices.signIn(
        link.value,
        deviceName(request.headers.get("user-agent") ?? ""),
      );

      yield* Effect.transposeOption(
        Option.map(Option.flatten(before), ({ id }) => devices.signOut(id)),
      );

      return token;
    }),
    () => error(401, "This link no longer works."),
  );

  Session.save(cookies, token);

  return new Response(null, { status: 204 });
};
