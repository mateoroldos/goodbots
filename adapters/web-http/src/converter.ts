import { BunWorker } from "@effect/platform-bun";
import type { Scope } from "effect";
import { Duration, Effect, Layer, Schedule, ScopedRef, Semaphore } from "effect";
import { RpcClient } from "effect/rpc";
import { Worker as EffectWorker } from "effect/workers";
import { Conversion } from "./conversion.ts";

/** Why a page didn't convert: it took too long, it took too much memory, it nests too deep, or the worker broke. */
export type Failure = "slow" | "heavy" | "deep" | "broken";

export type Convert = (
  html: string,
  url: string,
) => Effect.Effect<{ readonly content: string; readonly title: string }, Failure>;

/** How often the memory in use is read while a page converts. */
const glance = "20 millis";

/**
 * Ends once this process holds `megabytes` more than the least it held since the start. Bun gives a worker no memory
 * limit of its own, so the whole process is measured: whatever else it does meanwhile counts too. From the least,
 * not the first, so that memory an ended worker is still giving back doesn't hide what this page takes.
 */
const grown = (megabytes: number) =>
  Effect.suspend(() => {
    let least = process.memoryUsage.rss();

    return Effect.repeat(
      Effect.sync(() => {
        const held = process.memoryUsage.rss();
        least = Math.min(least, held);

        return held - least;
      }),
      { schedule: Schedule.spaced(glance), until: (more) => more > megabytes * 1024 * 1024 },
    );
  });

/**
 * Converts pages in a worker `spawn` starts, one at a time. A page that takes longer than `limit` or more than
 * `megabytes` of memory, or whose caller stops waiting, ends that worker, not just the wait for it, and the next
 * page gets a fresh one.
 */
export const make = (
  spawn: () => Worker,
  {
    limit = Duration.seconds(5),
    megabytes = 512,
  }: { readonly limit?: Duration.Input | undefined; readonly megabytes?: number | undefined } = {},
): Effect.Effect<Convert, never, Scope.Scope> =>
  Effect.gen(function* () {
    const worker = Layer.build(
      RpcClient.layerProtocolWorker({ size: 1 }).pipe(Layer.provide(BunWorker.layer(spawn))),
    ).pipe(
      Effect.flatMap((context) => Effect.provideContext(RpcClient.make(Conversion.group), context)),
      // A worker stuck in a page never answers a request to close, so it is ended at once.
      Effect.provideService(EffectWorker.CloseTimeout, Duration.zero),
      Effect.orDie,
    );

    const current = yield* ScopedRef.fromAcquire(worker);
    const one = yield* Semaphore.make(1);

    return (html, url) =>
      ScopedRef.get(current).pipe(
        Effect.flatMap((client) => client.Convert({ html, url })),
        // Stopped by the limit or by a caller that no longer waits, the worker is still in its page, so it goes.
        Effect.onInterrupt(() => ScopedRef.set(current, worker)),
        Effect.raceFirst(
          Effect.andThen(
            grown(megabytes),
            Effect.logWarning(
              "A page took too much memory to convert, so its worker was replaced",
            ).pipe(Effect.andThen(Effect.fail("heavy" as const))),
          ),
        ),
        Effect.timeoutOrElse({
          duration: limit,
          orElse: () =>
            Effect.logWarning("A page took too long to convert, so its worker was replaced").pipe(
              Effect.andThen(Effect.fail("slow" as const)),
            ),
        }),
        Effect.catchTags({
          TooDeep: () => Effect.fail("deep" as const),
          RpcClientError: (error) =>
            Effect.andThen(
              Effect.logWarning("The worker that converts pages failed", error),
              Effect.fail("broken" as const),
            ),
        }),
        one.withPermits(1),
      );
  });

export * as Converter from "./converter.ts";
