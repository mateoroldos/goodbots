import type { Redacted } from "effect";
import {
  Array,
  Clock,
  Context,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  String,
} from "effect";
import type { Digest } from "effect/crypto";
import type { SecureRandom } from "effect/crypto/SecureRandom";
import { Token } from "./token.ts";

/** How long a link works. */
const lifetime = Duration.toMillis("10 minutes");

const suffix = ".link";

/**
 * The links that sign a device in, each good for one sign-in. A link is an empty file named by its token's hash, in a
 * folder only you can open: so a command makes one without asking the server, and being able to write there is what
 * proves you may.
 */
export interface Interface {
  /** Makes a link, and answers the token it carries. */
  readonly make: Effect.Effect<Redacted.Redacted>;
  /** Uses up the link of `token`. Answers whether it still worked: of any number of calls, one is told it did. */
  readonly take: (token: Redacted.Redacted) => Effect.Effect<boolean>;
  /** Ends every link not used yet. */
  readonly cancel: Effect.Effect<void>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/DeviceLinks") {}

/** The links in `folder`. */
export const layer = (folder: string) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const context = yield* Effect.context<Digest.Digest | SecureRandom>();

      yield* fileSystem.makeDirectory(folder, { recursive: true, mode: 0o700 });
      // A folder that was there keeps its own mode.
      yield* fileSystem.chmod(folder, 0o700);

      const fileOf = (token: Redacted.Redacted) =>
        Effect.map(Token.hashOf(token), (hash) => path.join(folder, `${hash}${suffix}`));

      const make = Effect.gen(function* () {
        const token = yield* Token.fresh;
        const file = yield* fileOf(token);
        const now = yield* Clock.currentTimeMillis;

        yield* fileSystem.writeFileString(file, "", { mode: 0o600 });
        yield* fileSystem.utimes(file, new Date(now), new Date(now));

        return token;
      }).pipe(Effect.orDie, Effect.provideContext(context), Effect.withSpan("DeviceLinks.make"));

      /** Deletes `file`. Answers whether this is what deleted it, which the file system tells one caller alone. */
      const removed = (file: string) =>
        fileSystem.remove(file).pipe(
          Effect.as(true),
          Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
        );

      const take = Effect.fn("DeviceLinks.take")(
        function* (token: Redacted.Redacted) {
          const file = yield* fileOf(token);

          const madeAt = Option.flatMap(
            yield* Effect.option(fileSystem.stat(file)),
            ({ mtime }) => mtime,
          );

          const isMine = yield* removed(file);
          const now = yield* Clock.currentTimeMillis;

          return (
            isMine &&
            Option.exists(madeAt, (madeAt) => {
              const age = now - madeAt.getTime();

              // One made in the future, by a clock that has gone back since, could last for years.
              return age >= -lifetime && age < lifetime;
            })
          );
        },
        Effect.orDie,
        Effect.provideContext(context),
      );

      const cancel = Effect.gen(function* () {
        const files = Array.filter(
          yield* fileSystem.readDirectory(folder),
          String.endsWith(suffix),
        );

        yield* Effect.forEach(files, (file) => removed(path.join(folder, file)), { discard: true });
      }).pipe(Effect.orDie, Effect.withSpan("DeviceLinks.cancel"));

      return Service.of({ make, take, cancel });
    }),
  );

export * as DeviceLinks from "./device-links.ts";
