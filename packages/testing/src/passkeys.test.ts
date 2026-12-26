import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { DeviceLinks } from "@goodbots/core/device-links";
import { Devices } from "@goodbots/core/devices";
import { Passkeys } from "@goodbots/core/passkeys";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import type { Device } from "@goodbots/domain/device";
import { WebAuthn } from "@goodbots/passkeys/webauthn";
import type { Redacted } from "effect";
import { Array, Effect, FileSystem, Layer, Option } from "effect";
import { Digest, Mac } from "effect/crypto";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";
import type { Ceremony } from "./stand-in-passkey.ts";
import { StandInPasskey } from "./stand-in-passkey.ts";

const origin = "https://goodbots.example:8443";
const host = "goodbots.example";

type Services = Passkeys.Service | Devices.Service | DeviceLinks.Service | ActivityLog.Service;

/** Runs `test` on an empty database. */
const onEmpty = <A, E>(test: Effect.Effect<A, E, Services>) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped();

    return yield* test.pipe(
      Effect.provide(
        Passkeys.layer.pipe(
          Layer.provideMerge(Devices.layer),
          Layer.provideMerge(DeviceLinks.layer(folder)),
          Layer.provideMerge(SqliteDatabase.layer({ filename: ":memory:" })),
          Layer.provide([WebAuthn.layer(origin), Mac.layerWebCrypto, Digest.layerWebCrypto]),
          Layer.provide(layerWebCrypto),
        ),
      ),
    );
  }).pipe(Effect.provide(BunServices.layer));

const signedInByLink = Effect.gen(function* () {
  const devices = yield* Devices.Service;
  const link = yield* DeviceLinks.Service.use(({ make }) => make);

  return yield* devices.signIn(link, "Laptop", Option.none());
});

/** Adds a new passkey on `device`, with what `wrong` says in place of what is right. */
const added = (device: Device, wrong: Partial<Ceremony> = {}) =>
  Effect.gen(function* () {
    const passkeys = yield* Passkeys.Service;
    const passkey = yield* Effect.promise(() => StandInPasskey.make());
    const { challenge } = yield* passkeys.startAdding(device);

    const answer = yield* Effect.promise(() => passkey.made({ challenge, origin, host, ...wrong }));

    yield* passkeys.add(device, answer, "Safari on iPhone");

    return passkey;
  });

type StandIn = Effect.Success<ReturnType<typeof added>>;

const answerOf = (passkey: StandIn, wrong: Partial<Ceremony> = {}) =>
  Effect.gen(function* () {
    const { challenge } = yield* Passkeys.Service.use(({ startSignIn }) => startSignIn);

    return yield* Effect.promise(() => passkey.signed({ challenge, origin, host, ...wrong }));
  });

const signedIn = (passkey: StandIn, wrong?: Partial<Ceremony>) =>
  Effect.gen(function* () {
    const passkeys = yield* Passkeys.Service;

    return yield* passkeys.signIn(yield* answerOf(passkey, wrong), "Phone", Option.none());
  });

const isSignedIn = (token: Redacted.Redacted) =>
  Effect.map(
    Devices.Service.use((devices) => devices.of(token)),
    Option.isSome,
  );

it.effect("a passkey signs in each time it answers, and each answer counts once", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkeys = yield* Passkeys.Service;
      const { device } = yield* signedInByLink;
      const passkey = yield* added(device);

      const answer = yield* answerOf(passkey);

      const tries = yield* Effect.forEach(
        Array.range(1, 5),
        () => Effect.option(passkeys.signIn(answer, "Phone", Option.none())),
        { concurrency: "unbounded" },
      );

      const again = yield* signedIn(passkey);

      assert.lengthOf(Array.getSomes(tries), 1);
      assert.isTrue(yield* isSignedIn(again.token));
    }),
  ),
);

const wrongs: ReadonlyArray<[string, Partial<Ceremony>]> = [
  ["another site", { origin: "https://evil.example" }],
  ["another port of the host", { origin: "https://goodbots.example" }],
  ["another host", { host: "example" }],
  ["no one it checked", { isVerified: false }],
  ["a challenge goodbots never asked", { challenge: "AAAA" }],
];

it.effect.each(wrongs)("a passkey for %s is not added", ([, wrong]) =>
  onEmpty(
    Effect.gen(function* () {
      const { device } = yield* signedInByLink;
      const refused = yield* Effect.flip(added(device, wrong));

      assert.strictEqual(refused._tag, "PasskeyRefused");
      assert.isEmpty(yield* Passkeys.Service.use(({ list }) => list));
    }),
  ),
);

it.effect.each(wrongs)("a passkey that answers for %s signs no one in", ([, wrong]) =>
  onEmpty(
    Effect.gen(function* () {
      const passkey = yield* added((yield* signedInByLink).device);
      const refused = yield* Effect.flip(signedIn(passkey, wrong));

      assert.strictEqual(refused._tag, "PasskeyRefused");
    }),
  ),
);

it.effect("a passkey goodbots doesn't know, or that another signs for, signs no one in", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkeys = yield* Passkeys.Service;
      const known = yield* added((yield* signedInByLink).device);
      const stranger = yield* Effect.promise(() => StandInPasskey.make());

      const unknown = yield* Effect.flip(signedIn(stranger));
      const { id, rawId } = yield* answerOf(known);
      const forged = { ...(yield* answerOf(stranger)), id, rawId };
      const asKnown = yield* Effect.flip(passkeys.signIn(forged, "Phone", Option.none()));

      assert.strictEqual(unknown._tag, "PasskeyRefused");
      assert.strictEqual(asKnown._tag, "PasskeyRefused");
    }),
  ),
);

it.effect("a copy of a passkey that counts its uses is refused once it falls behind", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkey = yield* added((yield* signedInByLink).device, { uses: 1 });

      yield* signedIn(passkey, { uses: 5 });
      const behind = yield* Effect.flip(signedIn(passkey, { uses: 5 }));

      assert.strictEqual(behind._tag, "PasskeyRefused");
    }),
  ),
);

it.effect("a challenge ends after five minutes, and adds no passkey when it was to sign in", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkeys = yield* Passkeys.Service;
      const { device } = yield* signedInByLink;
      const passkey = yield* added(device);

      const asked = yield* passkeys.startSignIn;
      const other = yield* Effect.flip(added(device, { challenge: asked.challenge }));

      const inTime = yield* answerOf(passkey);
      yield* TestClock.adjust("299 seconds");
      yield* passkeys.signIn(inTime, "Phone", Option.none());

      const answer = yield* answerOf(passkey);
      yield* TestClock.adjust("5 minutes");
      const late = yield* Effect.flip(passkeys.signIn(answer, "Phone", Option.none()));

      assert.strictEqual(other._tag, "PasskeyRefused");
      assert.strictEqual(late._tag, "PasskeyRefused");
    }),
  ),
);

it.effect("adding one needs a sign-in from the last ten minutes, and is told which there are", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkeys = yield* Passkeys.Service;
      const { device } = yield* signedInByLink;
      const passkey = yield* added(device);

      const { id } = yield* answerOf(passkey);
      const { known } = yield* passkeys.startAdding(device);
      yield* TestClock.adjust("10 minutes");
      const late = yield* Effect.flip(passkeys.startAdding(device));

      assert.deepStrictEqual(known, [id]);
      assert.strictEqual(late._tag, "SignInTooOld");
    }),
  ),
);

it.effect("removing a passkey signs out what it signed in, and nothing else", () =>
  onEmpty(
    Effect.gen(function* () {
      const passkeys = yield* Passkeys.Service;
      const log = yield* ActivityLog.Service;
      const laptop = yield* signedInByLink;
      const passkey = yield* added(laptop.device);
      const phone = yield* signedIn(passkey);
      const [kept] = yield* passkeys.list;

      assert.isDefined(kept);
      yield* passkeys.remove(kept.id);
      yield* passkeys.remove(kept.id);
      const gone = yield* Effect.flip(signedIn(passkey));

      assert.isFalse(yield* isSignedIn(phone.token));
      assert.isTrue(yield* isSignedIn(laptop.token));
      assert.strictEqual(gone._tag, "PasskeyRefused");
      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action._tag),
        ["PasskeyRemoved", "DeviceSignedIn", "PasskeyAdded", "DeviceSignedIn"],
      );
    }),
  ),
);
