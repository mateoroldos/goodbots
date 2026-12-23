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

/** How long a worker may take to start: about half a second on an idle machine, many times that on a busy one. */
const startLimit = Duration.seconds(30);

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
 * page gets a fresh one. So does the page after one whose worker died. A worker's start counts toward neither limit.
 */
export const make = (
  spawn: () => Worker,
  {
    limit = Duration.seconds(5),
    megabytes = 512,
  }: { readonly limit?: Duration.Input | undefined; readonly megabytes?: number | undefined } = {},
): Effect.Effect<Convert, never, Scope.Scope> =>
  Effect.gen(function* () {
    // The worker in use, and who waits to hear that it ended.
    let latest: Worker | undefined;
    const waiting = new Set<() => void>();
    // Whether it ended and none has taken its place, so the next page starts another.
    let dead = false;

    /** Ends once the worker in use ends on its own: a crash, or the system ending it. */
    const ended = Effect.callback<void>((resume) => {
      const tell = () => resume(Effect.void);
      waiting.add(tell);

      return Effect.sync(() => waiting.delete(tell));
    });

    const watched = () => {
      const started = spawn();

      const gone = () => {
        // One goodbots replaced ends too, after the next has started.
        if (started === latest) {
          dead = true;

          // Telling one can start the next page at once, which waits on the next worker, not this one.
          const told = [...waiting];
          waiting.clear();
          told.forEach((tell) => tell());
        }
      };

      latest = started;
      dead = false;
      started.addEventListener("close", gone);
      started.addEventListener("error", gone);

      return started;
    };

    const worker = Layer.build(
      RpcClient.layerProtocolWorker({ size: 1 }).pipe(Layer.provide(BunWorker.layer(watched))),
    ).pipe(
      Effect.flatMap((context) => Effect.provideContext(RpcClient.make(Conversion.group), context)),
      // A worker stuck in a page never answers a request to close, so it is ended at once.
      Effect.provideService(EffectWorker.CloseTimeout, Duration.zero),
      Effect.orDie,
    );

    const current = yield* ScopedRef.fromAcquire(worker);
    const one = yield* Semaphore.make(1);

    const replace = Effect.suspend(() => {
      // From here on, the end of the worker being replaced is no page's news.
      latest = undefined;

      return ScopedRef.set(current, worker);
    });

    return (html, url) =>
      Effect.suspend(() => (dead ? replace : Effect.void)).pipe(
        Effect.andThen(ScopedRef.get(current)),
        // A caller that stops waiting here leaves the worker to start for the next page.
        Effect.tap((client) =>
          client.Ready().pipe(
            Effect.timeoutOrElse({
              duration: startLimit,
              orElse: () =>
                Effect.logWarning(
                  "The worker that converts pages didn't start, so it was replaced",
                ).pipe(Effect.andThen(replace), Effect.andThen(Effect.fail("broken" as const))),
            }),
          ),
        ),
        Effect.flatMap((client) =>
          client.Convert({ html, url }).pipe(
            // Stopped by a limit or by a caller that no longer waits, the worker is still in its page, so it goes.
            Effect.onInterrupt(() => replace),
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
                Effect.logWarning(
                  "A page took too long to convert, so its worker was replaced",
                ).pipe(Effect.andThen(Effect.fail("slow" as const))),
            }),
          ),
        ),
        // A worker that died answers nothing, so its end is heard, not waited out.
        Effect.raceFirst(
          Effect.andThen(
            ended,
            Effect.logWarning("The worker that converts pages ended, so it was replaced").pipe(
              Effect.andThen(Effect.fail("broken" as const)),
            ),
          ),
        ),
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
