import "./reflect.ts";
import type { IsAsked } from "@goodbots/core/passkey-checker";
import { PasskeyChecker } from "@goodbots/core/passkey-checker";
import type { Credential, MadePasskey, SignedAnswer } from "@goodbots/domain/passkey";
import { PasskeyRefused } from "@goodbots/domain/passkey";
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { Effect, Layer } from "effect";
import { Base64Url } from "effect/encoding";

/** Runs a check of the library, which throws at what it doesn't accept and asks of each challenge whether goodbots made it. */
const checked = <A>(
  isAsked: IsAsked,
  check: (isAsked: (challenge: string) => Promise<boolean>) => Promise<A>,
) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<never>();

    return yield* Effect.tryPromise({
      try: () => check((challenge) => Effect.runPromiseWith(context)(isAsked(challenge))),
      catch: () => new PasskeyRefused(),
    });
  });

/** Checks passkeys for the goodbots at `origin`, to the port. */
export const layer = (origin: string) => {
  const { hostname: host } = new URL(origin);

  const expected = {
    expectedOrigin: origin,
    expectedRPID: host,
    // A face, a finger or a screen lock: a passkey left unlocked isn't you.
    requireUserVerification: true,
  };

  const made = Effect.fn("WebAuthn.made")(function* (answer: MadePasskey, isAsked: IsAsked) {
    const { registrationInfo } = yield* checked(isAsked, (expectedChallenge) =>
      verifyRegistrationResponse({
        response: { ...answer, clientExtensionResults: {} },
        expectedChallenge,
        ...expected,
      }),
    );

    if (registrationInfo === undefined) {
      return yield* new PasskeyRefused();
    }

    const { id, publicKey, counter } = registrationInfo.credential;

    return { id, publicKey: Base64Url.encode(publicKey), uses: counter };
  });

  const signed = Effect.fn("WebAuthn.signed")(function* (
    answer: SignedAnswer,
    { id, publicKey, uses }: Credential,
    isAsked: IsAsked,
  ) {
    const key = yield* Effect.orDie(Effect.fromResult(Base64Url.decode(publicKey)));

    let answeredTo = "";

    const { verified, authenticationInfo } = yield* checked(isAsked, (isAsked) =>
      verifyAuthenticationResponse({
        response: { ...answer, clientExtensionResults: {} },
        expectedChallenge: (challenge) => {
          answeredTo = challenge;

          return isAsked(challenge);
        },
        credential: { id, publicKey: new Uint8Array(key), counter: uses },
        ...expected,
      }),
    );

    if (!verified) {
      return yield* new PasskeyRefused();
    }

    return { challenge: answeredTo, uses: authenticationInfo.newCounter };
  });

  return Layer.succeed(PasskeyChecker.Service, { host, made, signed });
};

export * as WebAuthn from "./webauthn.ts";
