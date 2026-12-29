import { BunWorker } from "@effect/platform-bun";
import type { Scope } from "effect";
import { Duration, Effect, Layer, Schedule, ScopedRef, Semaphore } from "effect";
import { RpcClient } from "effect/rpc";
import { RpcClientError } from "effect/rpc/RpcClientError";
import { Worker as EffectWorker } from "effect/workers";

/** Why a job gave no answer: it took too long, it took too much memory, or the worker broke. */
export type Failure = "slow" | "heavy" | "broken";

const warn = (does: string, what: string) => Effect.logWarning(`The worker that ${does} ${what}`);

/** What any such worker answers, once it has started: on a busy machine that takes longer than most jobs. */
interface Client {
  readonly Ready: () => Effect.Effect<void, RpcClientError>;
}

/** Asks the worker for one job. */
export type Run<C extends Client> = <A, E>(
  job: (client: C) => Effect.Effect<A, E | RpcClientError>,
) => Effect.Effect<A, E | Failure>;

interface Options<C extends Client> {
  readonly spawn: () => Worker;
  /** The client of what the worker serves. */
  readonly client: Effect.Effect<C, never, RpcClient.Protocol | Scope.Scope>;
  /** What the worker does, as a log says it: "The worker that `does` ended". */
  readonly does: string;
  /** How long one job may take. */
  readonly limit: Duration.Input;
  /** How much memory one job may take. */
  readonly megabytes: number;
}

/** How long a worker may take to start: about half a second on an idle machine, many times that on a busy one. */
const startLimit = Duration.seconds(30);

/** How often the memory in use is read during a job. */
const glance = "20 millis";

/**
 * Ends once this process holds `megabytes` more than the least it held since the start. Bun gives a worker no memory
 * limit of its own, so the whole process is measured: whatever else it does meanwhile counts too. From the least,
 * not the first, so that memory an ended worker is still giving back doesn't hide what this job takes.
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
 * Runs jobs in a worker `spawn` starts, one at a time. A job that takes longer than `limit` or more than `megabytes` of
 * memory, or whose caller stops waiting, ends that worker, not just the wait for it, and the next job gets a fresh one.
 * So does the job after one whose worker died. A worker's start counts toward neither limit.
 */
export const make = <C extends Client>({
  spawn,
  client,
  does,
  limit,
  megabytes,
}: Options<C>): Effect.Effect<Run<C>, never, Scope.Scope> =>
  Effect.gen(function* () {
    // The worker in use, and who waits to hear that it ended.
    let latest: Worker | undefined;
    const waiting = new Set<() => void>();
    // Whether it ended and none has taken its place, so the next job starts another.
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

          // Telling one can start the next job at once, which waits on the next worker, not this one.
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
      Effect.flatMap((context) => Effect.provideContext(client, context)),
      // A worker stuck in a job never answers a request to close, so it is ended at once.
      Effect.provideService(EffectWorker.CloseTimeout, Duration.zero),
      Effect.orDie,
    );

    const current = yield* ScopedRef.fromAcquire(worker);
    const one = yield* Semaphore.make(1);

    const replace = Effect.suspend(() => {
      // From here on, the end of the worker being replaced is no job's news.
      latest = undefined;

      return ScopedRef.set(current, worker);
    });

    return (job) =>
      Effect.suspend(() => (dead ? replace : Effect.void)).pipe(
        Effect.andThen(ScopedRef.get(current)),
        // A caller that stops waiting here leaves the worker to start for the next job.
        Effect.tap((started) =>
          started.Ready().pipe(
            Effect.timeoutOrElse({
              duration: startLimit,
              orElse: () =>
                warn(does, "didn't start, so it was replaced").pipe(
                  Effect.andThen(replace),
                  Effect.andThen(Effect.fail("broken" as const)),
                ),
            }),
          ),
        ),
        Effect.flatMap((started) =>
          job(started).pipe(
            // Stopped by a limit or by a caller that no longer waits, the worker is still in its job, so it goes.
            Effect.onInterrupt(() => replace),
            Effect.raceFirst(
              Effect.andThen(
                grown(megabytes),
                warn(does, "took too much memory, so it was replaced").pipe(
                  Effect.andThen(Effect.fail("heavy" as const)),
                ),
              ),
            ),
            Effect.timeoutOrElse({
              duration: limit,
              orElse: () =>
                warn(does, "took too long, so it was replaced").pipe(
                  Effect.andThen(Effect.fail("slow" as const)),
                ),
            }),
          ),
        ),
        // A worker that died answers nothing, so its end is heard, not waited out.
        Effect.raceFirst(
          Effect.andThen(
            ended,
            warn(does, "ended, so it was replaced").pipe(
              Effect.andThen(Effect.fail("broken" as const)),
            ),
          ),
        ),
        Effect.catchIf(
          (error) => error instanceof RpcClientError,
          (error) =>
            Effect.logWarning(`The worker that ${does} failed`, error).pipe(
              Effect.andThen(Effect.fail("broken" as const)),
            ),
        ),
        one.withPermits(1),
      );
  });

export * as LimitedWorker from "./limited-worker.ts";
