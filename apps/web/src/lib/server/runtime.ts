import type { Layer } from "effect";
import { Effect, ManagedRuntime, Result } from "effect";
import { Core } from "./core.ts";

type Services = Layer.Success<typeof Core.layer>;

type Runtime = ManagedRuntime.ManagedRuntime<Services, Layer.Error<typeof Core.layer>>;

declare global {
  /** Kept on `globalThis` so a dev reload of this module replaces the runtime instead of starting a second one. */
  var goodbotsRuntime: Runtime | undefined;
}

/**
 * Builds core's one runtime for this process, replacing any earlier one, and disposes it when the server shuts down.
 * Built eagerly, so a broken config or database stops the server at start instead of failing the first request.
 */
export const start = () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const previous = globalThis.goodbotsRuntime;

      if (previous === undefined) {
        process.once("sveltekit:shutdown", () => void globalThis.goodbotsRuntime?.dispose());
      } else {
        yield* Effect.promise(() => previous.dispose());
      }

      const runtime = ManagedRuntime.make(Core.layer);

      yield* Effect.promise(() => runtime.runPromise(Effect.void));

      globalThis.goodbotsRuntime = runtime;
    }),
  );

/**
 * Runs one core call on the process's runtime. `failed` turns each expected error into what the caller
 * returns: an outcome value the page branches on, or a thrown `error(status, message)`. A defect throws to `handleError`.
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
  const runtime = globalThis.goodbotsRuntime;

  if (runtime === undefined) {
    throw new Error(
      "Core's runtime is not running: the init hook builds it before the first request.",
    );
  }

  return runtime.runPromise(Effect.result(effect)).then(
    Result.match({
      onSuccess: (value): A | B => value,
      onFailure: (error): A | B => {
        if (failed === undefined) {
          throw new Error("A core call without expected errors failed with one.", { cause: error });
        }

        return failed(error);
      },
    }),
  );
}

export * as CoreRuntime from "./runtime.ts";
