import { Clock, Duration, Effect, HashMap, Ref, Result } from "effect";
import { Mac } from "effect/crypto";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Base64Url } from "effect/encoding";

/** How long you have to answer. */
const lifetime = Duration.toMillis("5 minutes");

const size = { end: 8, random: 16 };

const signedFor = (purpose: string, body: Uint8Array) =>
  new Uint8Array([...body, ...new TextEncoder().encode(purpose)]);

const endOf = (body: Uint8Array) => new DataView(body.buffer).getFloat64(0);

/**
 * The challenges a passkey answers. Anyone may ask for one, so none is kept until it was answered well: each carries when
 * it ends, signed with a key this process made. A restart ends them all.
 */
export const make = Effect.gen(function* () {
  const mac = yield* Mac.Mac;
  const random = yield* SecureRandom;
  const key = yield* mac.generateKey(Mac.hmacSha256);
  /** Those answered, each with its end. */
  const spent = yield* Ref.make(HashMap.empty<string, number>());

  /** A new challenge, good only for `purpose`. */
  const fresh = Effect.fn("Challenges.fresh")(function* (purpose: string) {
    const body = new Uint8Array(size.end + size.random);

    new DataView(body.buffer).setFloat64(0, (yield* Clock.currentTimeMillis) + lifetime);
    body.set(yield* random.randomBytes(size.random), size.end);

    return Base64Url.encode(
      new Uint8Array([...body, ...(yield* mac.sign(key, signedFor(purpose, body)))]),
    );
  }, Effect.orDie);

  /** Whether `challenge` was made here for `purpose`, and hasn't ended. */
  const isAsked = (purpose: string) =>
    Effect.fn("Challenges.isAsked")(function* (challenge: string) {
      const bytes = Result.getOrElse(Base64Url.decode(challenge), () => new Uint8Array());
      const body = bytes.slice(0, size.end + size.random);

      const isOurs = yield* mac.verify(
        key,
        bytes.slice(size.end + size.random),
        signedFor(purpose, body),
      );

      return isOurs && (yield* Clock.currentTimeMillis) < endOf(body);
    }, Effect.orDie);

  /** Uses up a challenge that `isAsked`. Answers whether it was the first to: the same answer sent twice counts once. */
  const spend = Effect.fn("Challenges.spend")(function* (challenge: string) {
    const now = yield* Clock.currentTimeMillis;

    return yield* Ref.modify(spent, (all) => {
      const current = HashMap.filter(all, (end) => end > now);

      return [
        !HashMap.has(current, challenge),
        HashMap.set(current, challenge, now + lifetime),
      ] as const;
    });
  });

  return { fresh, isAsked, spend };
});

export * as Challenges from "./challenges.ts";
