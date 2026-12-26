import { DateTime, Schema } from "effect";
import type { Device } from "./device.ts";
import { DeviceName } from "./device.ts";
import { PrefixedId } from "./id.ts";

export const PasskeyId = PrefixedId("pky", "PasskeyId");

export type PasskeyId = typeof PasskeyId.Type;

/** What proves a passkey: it signs, and goodbots checks with the public key. None of it signs anyone in. */
export const Credential = Schema.Struct({
  /** The id the passkey's keeper gave it. */
  id: Schema.String,
  /** In base64url. */
  publicKey: Schema.String,
  /** How often it was used, by its own count. One kept on several devices always says 0. */
  uses: Schema.Int,
});

export type Credential = typeof Credential.Type;

const answered = <Fields extends Schema.Struct.Fields>(response: Fields) =>
  Schema.Struct({
    id: Schema.String,
    rawId: Schema.String,
    type: Schema.Literal("public-key"),
    response: Schema.Struct({ clientDataJSON: Schema.String, ...response }),
  });

/** What a browser brings of a passkey it just made, as WebAuthn writes it. */
export const MadePasskey = answered({ attestationObject: Schema.String });

export type MadePasskey = typeof MadePasskey.Type;

/** What a browser brings of a passkey that answered, as WebAuthn writes it. Nothing in it is checked yet. */
export const SignedAnswer = answered({
  authenticatorData: Schema.String,
  signature: Schema.String,
});

export type SignedAnswer = typeof SignedAnswer.Type;

/** A passkey that signs you in to goodbots with your face, your finger or your screen lock. */
export const Passkey = Schema.Struct({
  id: PasskeyId,
  /** The browser it was added in. */
  name: DeviceName,
  /** The host it is for. A browser offers it nowhere else, so it is of no use once goodbots moved. */
  host: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
});

export type Passkey = typeof Passkey.Type;

/** Whether a device signed in so lately that who holds it is you: a passkey lets in whoever adds it, for good. */
export const mayAddPasskey = ({ createdAt }: Device, now: DateTime.Utc) =>
  DateTime.isLessThan(now, DateTime.add(createdAt, { minutes: 10 }));

/** The device signed in too long ago to add a passkey. */
export class SignInTooOld extends Schema.TaggedError<
  SignInTooOld,
  { readonly brand: unique symbol }
>()("SignInTooOld", {}, { httpApiStatus: 403 }) {}

/** What the browser brought isn't of a passkey goodbots knows, or answers something it didn't ask, or too late. */
export class PasskeyRefused extends Schema.TaggedError<
  PasskeyRefused,
  { readonly brand: unique symbol }
>()("PasskeyRefused", {}, { httpApiStatus: 401 }) {}
