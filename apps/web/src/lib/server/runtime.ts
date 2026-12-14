import type { Layer } from "effect";
import { Effect, ManagedRuntime } from "effect";
import { Core } from "./core.ts";

type Runtime = ManagedRuntime.ManagedRuntime<
  Layer.Success<typeof Core.layer>,
  Layer.Error<typeof Core.layer>
>;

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

export * as CoreRuntime from "./runtime.ts";
