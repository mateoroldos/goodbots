import { error } from "@sveltejs/kit";
import { getRequestEvent } from "$app/server";
import { Devices } from "@goodbots/core/devices";
import type { Layer } from "effect";
import { Cause, Effect, Exit, ManagedRuntime, Result, Schedule, Semaphore, Stream } from "effect";
import { Core } from "./core.ts";
import { Mcp } from "./mcp.ts";

type Services = Layer.Success<typeof Core.layer>;

type Runtime = ManagedRuntime.ManagedRuntime<Services, Layer.Error<typeof Core.layer>>;

declare global {
  /** Kept on `globalThis` so a dev reload of this module replaces the runtime instead of starting a second one. */
  var goodbotsRuntime: Runtime | undefined;
  /** Lets one start run at a time: two quick dev reloads would otherwise open the database twice. */
  var goodbotsStarts: Semaphore.Semaphore | undefined;
  /** Aborted as the runtime starts to stop, so live streams on it end instead of waiting on services it closes. */
  var goodbotsStopping: AbortController | undefined;
  /** Built with the runtime, and disposed before it. */
  var goodbotsMcp: ReturnType<typeof Mcp.handler> | undefined;
}

/**
 * Stops the running runtime. Live streams end first, and `live` knows to follow the next one; then `/mcp`, so
 * waiting tool calls end before the services they wait on; then core.
 */
const halt = Effect.gen(function* () {
  const runtime = globalThis.goodbotsRuntime;
  const mcp = globalThis.goodbotsMcp;

  globalThis.goodbotsStopping?.abort();
  globalThis.goodbotsRuntime = undefined;
  globalThis.goodbotsMcp = undefined;

  if (mcp !== undefined) {
    yield* Effect.promise(() => mcp.dispose());
  }

  if (runtime !== undefined) {
    yield* Effect.promise(() => runtime.dispose());
  }
});

/** Makes `runtime` the running one, with `/mcp` on its services and a fresh signal for its stop. */
const install = (runtime: Runtime, mcp: ReturnType<typeof Mcp.handler>) => {
  globalThis.goodbotsStopping = new AbortController();
  globalThis.goodbotsRuntime = runtime;
  globalThis.goodbotsMcp = mcp;
};

/**
 * Builds core's one runtime for this process, replacing any earlier one, and disposes it when the server shuts down.
 * Built eagerly, so a broken config or database stops the server at start instead of failing the first request.
 */
export const start = () => {
  const starts = (globalThis.goodbotsStarts ??= Semaphore.makeUnsafe(1));

  return Effect.runPromise(
    Effect.gen(function* () {
      if (globalThis.goodbotsRuntime === undefined) {
        const services = yield* Effect.context<never>();

        process.once("sveltekit:shutdown", () => void Effect.runPromiseWith(services)(halt));
      } else {
        yield* halt;
      }

      const runtime = ManagedRuntime.make(Core.layer);

      const context = yield* Effect.promise(() => runtime.context());

      const mcp = Mcp.handler(context);

      // It is built on its own, and would otherwise keep what broke it for the first request.
      yield* Effect.promise(() => mcp.ready());

      install(runtime, mcp);
    }).pipe(Semaphore.withPermit(starts)),
  );
};

const current = () => {
  const runtime = globalThis.goodbotsRuntime;

  if (runtime === undefined) {
    throw new Error(
      "Core's runtime is not running: the init hook builds it before the first request.",
    );
  }

  return runtime;
};

/**
 * Runs one core call on the process's runtime. `failed` turns each expected error into what the caller
 * returns: an outcome value the page branches on, or a thrown `error(status, message)`. A defect throws to `handleError`.
 * The call stops when its request ends: the browser left, or shutdown force-closed it. Work that must
 * outlive the request, like a turn, runs in a fiber its core service owns.
 */
export function run<A>(effect: Effect.Effect<A, never, Services>): Promise<A>;
export function run<A, E, B>(
  effect: Effect.Effect<A, E, Services>,
  failed: (error: E) => B,
): Promise<A | B>;
export function run<A, E, B>(
  effect: Effect.Effect<A, E, Services>,
  failed?: (error: E) => B,
): Promise<A | B> {
  const runtime = current();
  const { signal } = getRequestEvent().request;

  return runtime.runPromiseExit(Effect.result(effect), { signal }).then((exit) => {
    if (Exit.isFailure(exit)) {
      if (Cause.hasInterruptsOnly(exit.cause)) {
        error(503, "goodbots stopped before it finished this request.");
      }

      throw Cause.squash(exit.cause);
    }

    return Result.match(exit.value, {
      onSuccess: (value): A | B => value,
      onFailure: (expected): A | B => {
        if (failed === undefined) {
          throw new Error("A core call without expected errors failed with one.", {
            cause: expected,
          });
        }

        return failed(expected);
      },
    });
  });
}

/** Succeeds once `signal` aborts. */
const aborted = (signal: AbortSignal) =>
  Effect.callback<void>((resume) => {
    const done = () => resume(Effect.void);

    if (signal.aborted) {
      done();
    }

    signal.addEventListener("abort", done, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", done));
  });

/** Resolves once the request ends, or a dev reload put a new runtime in place of `runtime`. */
const replaced = (runtime: Runtime, signal: AbortSignal) =>
  Effect.runPromise(
    Effect.sync(() => {
      const next = globalThis.goodbotsRuntime;

      return signal.aborted || (next !== undefined && next !== runtime);
    }).pipe(Effect.repeat({ until: (done) => done, schedule: Schedule.spaced("250 millis") })),
  );

const signedOut = (): never => error(401, "This browser isn't signed in.");

/**
 * Yields a core stream's values to a `query.live` for as long as its request lasts. `failed` turns an expected
 * error into a thrown `error(status, message)`, which ends the live query for good.
 * The stream stops when the request ends, so a closed tab leaves nothing running: Kit can't interrupt a pending
 * read, and leaves cleanup to the request's signal. It also stops when its runtime starts to stop; after a dev
 * reload it starts again on the new runtime, and each value is a fresh read, so nothing is lost. Once the device is
 * signed out it ends as the error 401: a page left open would otherwise go on showing what changes.
 */
// oxlint-disable-next-line effecttsgo/async-function -- Kit's query.live takes an async iterable, and this follows a dev reload onto the next runtime, which one Effect runtime can't do.
export async function* live<A, E>(
  stream: Stream.Stream<A, E, Services>,
  failed: (error: E) => never,
): AsyncGenerator<A> {
  const { request, locals } = getRequestEvent();
  const { signal } = request;
  const { device } = locals;

  if (device === undefined) {
    return signedOut();
  }

  while (!signal.aborted) {
    const runtime = current();
    const stopping = globalThis.goodbotsStopping?.signal ?? AbortSignal.abort();
    let isSignedOut = false;

    const signOut = Devices.Service.use((devices) => devices.ended(device.id)).pipe(
      Effect.andThen(
        Effect.sync(() => {
          isSignedOut = true;
        }),
      ),
    );

    // Expected errors travel as values, so only a defect throws.
    const values = await runtime.runPromise(
      Stream.toAsyncIterableEffect(
        Stream.result(stream).pipe(
          Stream.interruptWhen(
            Effect.raceFirst(aborted(AbortSignal.any([signal, stopping])), signOut),
          ),
        ),
      ),
    );

    try {
      for await (const value of values) {
        if (Result.isFailure(value)) {
          failed(value.failure);
        }

        yield value.success;
      }
    } catch (error_) {
      // A stream cut short by its runtime stopping resumes on the next one; anything else is a defect.
      if (!stopping.aborted) {
        throw error_;
      }
    }

    if (isSignedOut) {
      signedOut();
    }

    // Ended by the request, or on its own: done. Ended by its runtime stopping: follow the next one.
    if (!stopping.aborted) {
      return;
    }

    await replaced(runtime, signal);
  }
}

/** Answers a request to `/mcp`. */
export const mcp = (request: Request) => {
  const handler = globalThis.goodbotsMcp;

  // Only between two runtimes, as a dev reload swaps them: the agent can try again in a moment.
  if (handler === undefined) {
    return new Response("goodbots is restarting. Try again in a moment.", {
      status: 503,
      headers: { "retry-after": "1" },
    });
  }

  return handler.handler(request);
};

export * as CoreRuntime from "./runtime.ts";
