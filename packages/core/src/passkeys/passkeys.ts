import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { Device, DeviceName } from "@goodbots/domain/device";
import type { MadePasskey, SignedAnswer } from "@goodbots/domain/passkey";
import {
  mayAddPasskey,
  Passkey,
  PasskeyId,
  PasskeyRefused,
  SignInTooOld,
} from "@goodbots/domain/passkey";
import type { Redacted } from "effect";
import { Array, Context, DateTime, Effect, Layer, Option, Result } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import type { SignedIn } from "../devices/devices.ts";
import { Devices } from "../devices/devices.ts";
import { DeviceLinks } from "../devices/device-links.ts";
import { Challenges } from "./challenges.ts";
import { PasskeyChecker } from "./passkey-checker.ts";
import { PasskeyStore } from "./passkey-store.ts";

/** What a browser needs to make a passkey. */
export interface Adding {
  readonly host: string;
  readonly challenge: string;
  /** The credentials there are for this host, so no keeper of passkeys makes a second one. */
  readonly known: ReadonlyArray<string>;
}

/** What a browser needs to sign in with a passkey. It names none: who asks is not signed in. */
export interface Asking {
  readonly host: string;
  readonly challenge: string;
}

/** The passkeys that sign you in without a link. */
export interface Interface {
  /** Every passkey, the first added first. */
  readonly list: Effect.Effect<ReadonlyArray<Passkey>>;
  /** Starts to add one, from a device that signed in just now. */
  readonly startAdding: (device: Device) => Effect.Effect<Adding, SignInTooOld>;
  /** Adds the passkey the device made, called `name`. */
  readonly add: (
    device: Device,
    answer: MadePasskey,
    name: typeof DeviceName.Type,
  ) => Effect.Effect<void, PasskeyRefused>;
  readonly startSignIn: Effect.Effect<Asking>;
  /** Signs in the browser that brings a passkey's answer, as `Devices.signIn` does one that brings a link. */
  readonly signIn: (
    answer: SignedAnswer,
    name: typeof DeviceName.Type,
    before: Option.Option<Redacted.Redacted>,
  ) => Effect.Effect<SignedIn, PasskeyRefused>;
  /** Removes a passkey, signs out every device it signed in, and ends every link not used yet. */
  readonly remove: (passkeyId: PasskeyId) => Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Passkeys") {}

const signingIn = "sign in";

const addingOn = ({ id }: Device) => `add from ${id}`;

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* PasskeyStore.Service;
    const checker = yield* PasskeyChecker.Service;
    const devices = yield* Devices.Service;
    const links = yield* DeviceLinks.Service;
    const random = yield* SecureRandom;
    const challenges = yield* Challenges.make;

    // Only you can add or remove a passkey.
    const byYou = Effect.map(random.uuidV7(), (uuid) => ({
      activityId: ActivityId.fromUuid(uuid),
      actor: Actor.cases.You.make({}),
    }));

    const keptOf = (credentialId: string) =>
      Effect.map(
        store.list,
        Array.findFirst(({ credential }) => credential.id === credentialId),
      );

    const startAdding = Effect.fn("Passkeys.startAdding")(function* (device: Device) {
      if (!mayAddPasskey(device, yield* DateTime.now)) {
        return yield* new SignInTooOld();
      }

      return {
        host: checker.host,
        challenge: yield* challenges.fresh(addingOn(device)),
        known: Array.filterMap(yield* store.list, ({ passkey, credential }) =>
          passkey.host === checker.host ? Result.succeed(credential.id) : Result.failVoid,
        ),
      };
    });

    const add = Effect.fn("Passkeys.add")(function* (
      device: Device,
      answer: MadePasskey,
      name: typeof DeviceName.Type,
    ) {
      const credential = yield* checker.made(answer, challenges.isAsked(addingOn(device)));

      if (Option.isSome(yield* keptOf(credential.id))) {
        return yield* new PasskeyRefused();
      }

      const passkey = Passkey.make({
        id: PasskeyId.fromUuid(yield* random.uuidV7()),
        name,
        host: checker.host,
        createdAt: yield* DateTime.now,
      });

      yield* store.add({ passkey, credential }, yield* byYou);
    });

    const list = Effect.map(
      store.list,
      Array.map(({ passkey }) => passkey),
    );

    const startSignIn = Effect.map(challenges.fresh(signingIn), (challenge) => ({
      host: checker.host,
      challenge,
    }));

    const signIn = Effect.fn("Passkeys.signIn")(function* (
      answer: SignedAnswer,
      name: typeof DeviceName.Type,
      before: Option.Option<Redacted.Redacted>,
    ) {
      const found = yield* keptOf(answer.id);

      if (Option.isNone(found)) {
        return yield* new PasskeyRefused();
      }

      const { passkey, credential } = found.value;

      const { challenge, uses } = yield* checker.signed(
        answer,
        credential,
        challenges.isAsked(signingIn),
      );

      if (!(yield* challenges.spend(challenge))) {
        return yield* new PasskeyRefused();
      }

      yield* store.used(passkey.id, uses);

      return yield* devices.admit(passkey.id, name, before);
    });

    const remove = Effect.fn("Passkeys.remove")(function* (passkeyId: PasskeyId) {
      // As a sign-out does.
      yield* links.cancel;
      yield* store.remove(passkeyId, yield* byYou);
    });

    return Service.of({ list, startAdding, add, startSignIn, signIn, remove });
  }),
);

export * as Passkeys from "./passkeys.ts";
