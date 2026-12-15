import { error } from "@sveltejs/kit";
import { getRequestEvent } from "$app/server";
import type { Layer } from "effect";
import { Cause, Effect, Exit, ManagedRuntime, Result } from "effect";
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
  const runtime = globalThis.goodbotsRuntime;

  if (runtime === undefined) {
    throw new Error(
      "Core's runtime is not running: the init hook builds it before the first request.",
    );
  }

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

export * as CoreRuntime from "./runtime.ts";
