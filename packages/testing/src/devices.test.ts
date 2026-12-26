import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { DeviceLinks } from "@goodbots/core/device-links";
import { Devices } from "@goodbots/core/devices";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Action } from "@goodbots/domain/activity";
import type { DeviceId } from "@goodbots/domain/device";
import type { Duration, Scope } from "effect";
import { Array, Effect, Fiber, FileSystem, Layer, Option, Redacted } from "effect";
import { Digest } from "effect/crypto";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { TestClock } from "effect/testing";

const noon = Date.parse("2026-12-11T12:00:00Z");

/** Runs `test` at noon on an empty database, with the links in a folder others can open, as you may have made it. */
const onFolder = <A, E>(
  test: (
    folder: string,
  ) => Effect.Effect<
    A,
    E,
    | Devices.Service
    | DeviceLinks.Service
    | ActivityLog.Service
    | FileSystem.FileSystem
    | Scope.Scope
  >,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped();

    yield* fileSystem.chmod(folder, 0o755);
    yield* TestClock.setTime(noon);

    return yield* test(folder).pipe(
      Effect.provide(
        Devices.layer.pipe(
          Layer.provideMerge(DeviceLinks.layer(folder)),
          Layer.provideMerge(SqliteDatabase.layer({ filename: ":memory:" })),
          Layer.provide([layerWebCrypto, Digest.layerWebCrypto]),
        ),
      ),
    );
  }).pipe(Effect.provide(BunServices.layer));

/** Signs in with a new link. */
const signedIn = (name: string) =>
  Effect.gen(function* () {
    const devices = yield* Devices.Service;

    return yield* devices.signIn(
      yield* DeviceLinks.Service.use(({ make }) => make),
      name,
      Option.none(),
    );
  });

const isSignedIn = (token: Redacted.Redacted) =>
  Effect.map(
    Devices.Service.use((devices) => devices.of(token)),
    Option.isSome,
  );

it.effect("a link signs in one browser, however many bring it at once", () =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const link = yield* DeviceLinks.Service.use(({ make }) => make);

      const tries = yield* Effect.forEach(
        Array.range(1, 10),
        (n) => Effect.option(devices.signIn(link, `Browser ${n}`, Option.none())),
        { concurrency: "unbounded" },
      );

      const [first, ...others] = Array.getSomes(tries);

      assert.isDefined(first);
      assert.isEmpty(others);
      assert.isTrue(yield* isSignedIn(first.token));
      assert.isFalse(yield* isSignedIn(link));

      const late = yield* Effect.flip(devices.signIn(link, "Late", Option.none()));
      assert.strictEqual(late._tag, "DeviceLinkEnded");
    }),
  ),
);

it.effect("a link ends after ten minutes, and with any sign-out", () =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const links = yield* DeviceLinks.Service;

      const inTime = yield* links.make;
      const late = yield* links.make;
      yield* TestClock.adjust("599 seconds");
      const { device } = yield* devices.signIn(inTime, "Laptop", Option.none());

      yield* TestClock.adjust("1 second");
      const afterTen = yield* Effect.flip(devices.signIn(late, "Phone", Option.none()));

      const cancelled = yield* links.make;
      yield* devices.signOut(device.id);
      const afterSignOut = yield* Effect.flip(devices.signIn(cancelled, "Phone", Option.none()));

      assert.strictEqual(afterTen._tag, "DeviceLinkEnded");
      assert.strictEqual(afterSignOut._tag, "DeviceLinkEnded");
    }),
  ),
);

it.effect("a browser that signs in again is one device, and a link for another still works", () =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const links = yield* DeviceLinks.Service;

      const before = yield* signedIn("Laptop");
      const forPhone = yield* links.make;
      const again = yield* devices.signIn(yield* links.make, "Laptop", Option.some(before.token));
      const phone = yield* devices.signIn(forPhone, "Phone", Option.none());

      assert.isFalse(yield* isSignedIn(before.token));
      assert.isTrue(yield* isSignedIn(again.token));
      assert.isTrue(yield* isSignedIn(phone.token));
    }),
  ),
);

it.effect("signing out all others keeps this one, and cancels a link they may have made", () =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;

      yield* signedIn("Tablet");
      yield* TestClock.adjust("31 days");
      yield* signedIn("Phone");
      const laptop = yield* signedIn("Laptop");
      yield* signedIn("Work");
      const link = yield* DeviceLinks.Service.use(({ make }) => make);

      const names = Effect.map(devices.list, (all) => Array.map(all, ({ name }) => name));

      // The tablet's time was up.
      assert.sameMembers(yield* names, ["Phone", "Laptop", "Work"]);

      yield* devices.signOutOthers(laptop.device.id);
      const late = yield* Effect.flip(devices.signIn(link, "Late", Option.none()));

      assert.deepStrictEqual(yield* names, ["Laptop"]);
      assert.strictEqual(late._tag, "DeviceLinkEnded");
    }),
  ),
);

it.effect("signing a device out ends it alone, once, and activity names both", () =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const log = yield* ActivityLog.Service;

      const laptop = yield* signedIn("Firefox on Linux");
      const phone = yield* signedIn("Safari on iPhone");

      yield* devices.signOut(phone.device.id);
      yield* devices.signOut(phone.device.id);

      assert.isFalse(yield* isSignedIn(phone.token));
      assert.isTrue(yield* isSignedIn(laptop.token));

      assert.deepStrictEqual(
        Array.map(yield* log.latest(10), ({ action }) => action),
        [
          Action.cases.DeviceSignedOut.make({
            deviceId: phone.device.id,
            name: "Safari on iPhone",
          }),
          Action.cases.DeviceSignedIn.make({ deviceId: phone.device.id, name: "Safari on iPhone" }),
          Action.cases.DeviceSignedIn.make({
            deviceId: laptop.device.id,
            name: "Firefox on Linux",
          }),
        ],
      );
    }),
  ),
);

/** Whether a device used after each of `waits` is still signed in the last time. */
const afterWaits = (waits: ReadonlyArray<Duration.Input>) =>
  onFolder(() =>
    Effect.gen(function* () {
      const { token } = yield* signedIn("Laptop");

      const uses = yield* Effect.forEach(waits, (wait) =>
        Effect.andThen(TestClock.adjust(wait), isSignedIn(token)),
      );

      return Array.last(uses);
    }),
  );

it.effect.each<[string, ReadonlyArray<Duration.Input>, boolean]>([
  ["within 30 days of its sign-in", ["29 days"], true],
  ["within 30 days of each use", ["29 days", "29 days", "29 days"], true],
  ["30 days after its last use", ["29 days", "30 days"], false],
  [
    "90 days after it signed in, however much it was used",
    ["29 days", "29 days", "29 days", "3 days"],
    false,
  ],
])("a device %s", ([, waits, expected]) =>
  Effect.gen(function* () {
    assert.deepStrictEqual(yield* afterWaits(waits), Option.some(expected));
  }),
);

it.effect(
  "a device used by a clock that was years ahead is signed out once the clock is right",
  () =>
    onFolder(() =>
      Effect.gen(function* () {
        yield* TestClock.adjust("1000 days");
        const { token } = yield* signedIn("Laptop");
        yield* TestClock.setTime(noon);

        assert.isFalse(yield* isSignedIn(token));
      }),
    ),
);

it.effect.each<[string, (id: DeviceId) => Effect.Effect<void, never, Devices.Service>]>([
  ["it is signed out", (id) => Devices.Service.use((devices) => devices.signOut(id))],
  ["its time is up", () => TestClock.adjust("1 hour")],
])("what a device keeps open is told once %s", ([, end]) =>
  onFolder(() =>
    Effect.gen(function* () {
      const devices = yield* Devices.Service;
      const { device } = yield* signedIn("Laptop");
      const other = yield* signedIn("Phone");

      // Close to its end: it is looked at once a minute.
      yield* TestClock.adjust({ days: 29, hours: 23 });
      const ended = yield* Effect.forkChild(devices.ended(device.id));

      yield* devices.signOut(other.device.id);
      yield* TestClock.adjust("1 minute");
      assert.isUndefined(ended.pollUnsafe());

      yield* end(device.id);
      yield* Fiber.join(ended);
    }),
  ),
);

it.effect("only you can open the folder of links, and no file there tells a link", () =>
  onFolder((folder) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const link = yield* DeviceLinks.Service.use(({ make }) => make);

      const files = yield* fileSystem.readDirectory(folder);

      const contents = yield* Effect.forEach(files, (file) =>
        fileSystem.readFileString(`${folder}/${file}`),
      );

      assert.strictEqual((yield* fileSystem.stat(folder)).mode & 0o777, 0o700);
      assert.lengthOf(files, 1);
      assert.notInclude([...files, ...contents].join(), Redacted.value(link));
    }),
  ),
);
