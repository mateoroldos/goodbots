import type {
  Credential,
  MadePasskey,
  PasskeyRefused,
  SignedAnswer,
} from "@goodbots/domain/passkey";
import type { Effect } from "effect";
import { Context } from "effect";

/** Answers whether goodbots asked this challenge, for this. */
export type IsAsked = (challenge: string) => Effect.Effect<boolean>;

/**
 * Checks what a browser brings from a passkey: that it is for this goodbots, at its exact address, that it answers a
 * challenge goodbots asked, and that who holds it was checked, by face, finger or screen lock.
 */
export interface Interface {
  /** The host passkeys are for. */
  readonly host: string;
  /** The credential of a passkey just made. */
  readonly made: (
    answer: MadePasskey,
    isAsked: IsAsked,
  ) => Effect.Effect<Credential, PasskeyRefused>;
  /** Checks an answer signed by `credential`. Gives the challenge it answers, and how often it now says it was used. */
  readonly signed: (
    answer: SignedAnswer,
    credential: Credential,
    isAsked: IsAsked,
  ) => Effect.Effect<{ readonly challenge: string; readonly uses: number }, PasskeyRefused>;
}

export class Service extends Context.Service<Service, Interface>()(
  "@goodbots/core/PasskeyChecker",
) {}

export * as PasskeyChecker from "./passkey-checker.ts";
