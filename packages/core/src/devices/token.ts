import { Effect, Redacted } from "effect";
import { Digest } from "effect/crypto";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Base64Url } from "effect/encoding";

/** 32 random bytes, as text for a cookie or a link. Holding it is the proof, so goodbots keeps only its hash. */
export const fresh = Effect.gen(function* () {
  const random = yield* SecureRandom;

  return Redacted.make(Base64Url.encode(yield* random.randomBytes(32)));
});

/** What goodbots keeps of a token: hex, whatever text it is given. */
export const hashOf = (token: Redacted.Redacted) =>
  Digest.Digest.use((digest) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(Redacted.value(token))),
  );

export * as Token from "./token.ts";
