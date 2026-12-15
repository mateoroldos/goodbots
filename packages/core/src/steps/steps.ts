import type { Thread } from "@goodbots/domain/thread";
import { Context, Effect, Layer, Stream } from "effect";
import type { AiError, Prompt, Response, Tool, Toolkit } from "effect/ai";
import { LanguageModel } from "effect/ai";
import type { SecureRandom } from "effect/crypto/SecureRandom";
import type { ProjectStore } from "../projects/project-store.ts";
import { ProjectTools } from "../tools/project-tools.ts";

/** A piece of a step's answer as the model streams it, tool results included. */
export type Part = Response.StreamPart<Record<string, Tool.Any>>;

/**
 * One step of a turn: one model call, with the tools the thread's agent may use. Picking the tools and calling the
 * model happen together here, as a toolkit's type is invariant: the call must see each toolkit's own type.
 */
export interface Interface {
  /**
   * Streams the model's answer, offering the thread's tools and running each one it calls, except on the turn's
   * last step: its calls come back without results.
   */
  readonly stream: (
    thread: Thread,
    prompt: Prompt.Prompt,
    last: boolean,
  ) => Stream.Stream<Part, AiError.AiError, LanguageModel.LanguageModel>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Steps") {}

/**
 * One step with `toolkit`'s tools. Declare each tool with `failureMode: "return"`: its failures, bad parameters
 * included, then go back to the model to read, and the turn goes on.
 */
export const streamWith =
  <T extends Record<string, Tool.Any>>(toolkit: Toolkit.WithHandler<T>) =>
  (prompt: Prompt.Prompt, last: boolean) =>
    LanguageModel.streamText({ prompt, toolkit, disableToolCallResolution: last });

/** The thread's agent gets goodbots' project tools when the thread is in a project, and no tools otherwise. */
export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const services = yield* Effect.context<ProjectStore.Service | SecureRandom>();

    return Service.of({
      stream: (thread, prompt, last) =>
        thread.projectId === undefined
          ? LanguageModel.streamText({ prompt })
          : Stream.unwrap(
              Effect.map(
                Effect.provide(ProjectTools.forProject(thread.projectId, thread.agentId), services),
                (ready) => streamWith(ready)(prompt, last),
              ),
            ),
    });
  }),
);

export * as Steps from "./steps.ts";
