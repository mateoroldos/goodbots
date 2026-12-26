import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { DeviceName } from "@goodbots/domain/device";
import { Device, DeviceId, DeviceLinkEnded, isSignedIn } from "@goodbots/domain/device";
import type { PasskeyId } from "@goodbots/domain/passkey";
import type { Redacted } from "effect";
import { Array, Context, DateTime, Effect, Layer, Option, Stream } from "effect";
import type { Digest } from "effect/crypto";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { DeviceLinks } from "./device-links.ts";
import { DeviceStore } from "./device-store.ts";
import { Token } from "./token.ts";

export interface SignedIn {
  readonly device: Device;
  /** What the device shows from now on. It is given once: goodbots keeps only its hash. */
  readonly token: Redacted.Redacted;
}

/** Which browsers are signed in to goodbots. One that isn't gets nothing. */
export interface Interface {
  /**
   * Signs in the browser that brings the token of a link, as a new device called `name`. It takes the place of the device
   * the browser was, whose token is `before`, so one browser is one device.
   */
  readonly signIn: (
    link: Redacted.Redacted,
    name: typeof DeviceName.Type,
    before: Option.Option<Redacted.Redacted>,
  ) => Effect.Effect<SignedIn, DeviceLinkEnded>;
  /** Signs in the browser that brought this passkey, as a new device called `name`. `Passkeys` alone calls it, once it checked. */
  readonly admit: (
    passkeyId: PasskeyId,
    name: typeof DeviceName.Type,
    before: Option.Option<Redacted.Redacted>,
  ) => Effect.Effect<SignedIn>;
  /** The signed-in device that `token` is of, which counts as used now. None once it ended or was signed out. */
  readonly of: (token: Redacted.Redacted) => Effect.Effect<Option.Option<Device>>;
  /**
   * Signs a device out, and ends every link not used yet: whoever had the device may have made one. One signed out
   * already stays so.
   */
  readonly signOut: (deviceId: DeviceId) => Effect.Effect<void>;
  /** The devices signed in, the last used first. */
  readonly list: Effect.Effect<ReadonlyArray<Device>>;
  /** Signs out every device but this one, and ends every link not used yet. */
  readonly signOutOthers: (deviceId: DeviceId) => Effect.Effect<void>;
  /** Succeeds once a device is signed out, or within a minute of its end, for what stays open longer than a request. */
  readonly ended: (deviceId: DeviceId) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Devices") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* DeviceStore.Service;
    const links = yield* DeviceLinks.Service;
    const log = yield* ActivityLog.Service;
    const random = yield* SecureRandom;
    const context = yield* Effect.context<Digest.Digest | SecureRandom>();

    // Only you can sign a device in or out.
    const byYou = Effect.map(random.uuidV7(), (uuid) => ({
      activityId: ActivityId.fromUuid(uuid),
      actor: Actor.cases.You.make({}),
    }));

    const start = Effect.fn("Devices.start")(function* (
      name: typeof DeviceName.Type,
      before: Option.Option<Redacted.Redacted>,
      passkeyId: PasskeyId | undefined,
    ) {
      const now = yield* DateTime.now;
      const token = yield* Token.fresh;

      const device = Device.make({
        id: DeviceId.fromUuid(yield* random.uuidV7()),
        name,
        createdAt: now,
        usedAt: now,
      });

      const replaced = Option.flatten(
        yield* Effect.transposeOption(
          Option.map(before, (token) => Effect.flatMap(Token.hashOf(token), store.byTokenHash)),
        ),
      );

      yield* store.add(device, { tokenHash: yield* Token.hashOf(token), passkeyId }, yield* byYou);

      // No sign-out of yours, so a link you made for another device still works.
      if (Option.isSome(replaced)) {
        yield* store.remove(replaced.value.id, yield* byYou);
      }

      return { device, token };
    }, Effect.provideContext(context));

    const signIn = Effect.fn("Devices.signIn")(function* (
      link: Redacted.Redacted,
      name: typeof DeviceName.Type,
      before: Option.Option<Redacted.Redacted>,
    ) {
      if (!(yield* links.take(link))) {
        return yield* new DeviceLinkEnded();
      }

      return yield* start(name, before, undefined);
    });

    const admit = (
      passkeyId: PasskeyId,
      name: typeof DeviceName.Type,
      before: Option.Option<Redacted.Redacted>,
    ) => start(name, before, passkeyId);

    const of = Effect.fn("Devices.of")(function* (token: Redacted.Redacted) {
      const now = yield* DateTime.now;

      const device = Option.filter(yield* store.byTokenHash(yield* Token.hashOf(token)), (device) =>
        isSignedIn(device, now),
      );

      // Written once an hour, not on each request.
      if (
        Option.isNone(device) ||
        DateTime.isLessThan(now, DateTime.add(device.value.usedAt, { hours: 1 }))
      ) {
        return device;
      }

      const isThere = yield* store.use(device.value.id, now);

      return isThere ? Option.some({ ...device.value, usedAt: now }) : Option.none();
    }, Effect.provideContext(context));

    const signOut = Effect.fn("Devices.signOut")(function* (deviceId: DeviceId) {
      yield* links.cancel;
      yield* store.remove(deviceId, yield* byYou);
    });

    const list = Effect.gen(function* () {
      const now = yield* DateTime.now;

      return Array.filter(yield* store.list, (device) => isSignedIn(device, now));
    }).pipe(Effect.withSpan("Devices.list"));

    const signOutOthers = Effect.fn("Devices.signOutOthers")(function* (deviceId: DeviceId) {
      yield* links.cancel;

      const others = Array.filter(yield* list, ({ id }) => id !== deviceId);

      yield* Effect.forEach(
        others,
        ({ id }) => Effect.flatMap(byYou, (by) => store.remove(id, by)),
        {
          discard: true,
        },
      );
    });

    const ended = Effect.fn("Devices.ended")((deviceId: DeviceId) =>
      // A sign-out is activity; time alone is not.
      Stream.merge(log.follow, Stream.tick("1 minute")).pipe(
        Stream.mapEffect(() => Effect.all([store.byId(deviceId), DateTime.now])),
        Stream.takeWhile(([device, now]) =>
          Option.exists(device, (device) => isSignedIn(device, now)),
        ),
        Stream.runDrain,
      ),
    );

    return Service.of({ signIn, admit, of, signOut, list, signOutOthers, ended });
  }),
);

export * as Devices from "./devices.ts";
