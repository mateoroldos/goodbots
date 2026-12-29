import { FileRefused } from "@goodbots/domain/file";
import type { Settings } from "@goodbots/domain/settings";
import { Array, Effect, Option, Order, String } from "effect";
import type { Models } from "../models/models.ts";
import type { FileReader } from "./file-reader.ts";

const openAi = "openai/gpt-transcribe";

/** The models goodbots has write out a recording when you name none, in the order to try them. */
const usual = [
  openAi,
  "openrouter/openai/whisper-large-v3-turbo",
  // ChatGPT picks the model by itself.
  "chatgpt/transcribe",
];

const providerOf = (model: string) => Array.headNonEmpty(String.split(model, "/"));

/**
 * The models to ask, the next one when one fails: those `transcribe:` names, else the usual ones. Only one goodbots has
 * a key or a sign-in for. The provider of `model`, the agent's own, comes first, as it reads what you write already.
 */
const modelsFor = Effect.fnUntraced(function* (
  models: Models.Interface,
  { model: [first], transcribe }: Settings,
) {
  if (transcribe !== undefined) {
    return transcribe === "off" ? [] : yield* Effect.filter(transcribe, models.isSetUp);
  }

  const ownServer = yield* models.ownServer;

  const ready = yield* Effect.filter(usual, (name) =>
    // A server of your own seldom does this, and may not say so.
    name === openAi && Option.isSome(ownServer) ? Effect.succeed(false) : models.isSetUp(name),
  );

  return Array.sortWith(
    ready,
    (name) => (providerOf(name) === providerOf(first) ? 0 : 1),
    Order.Number,
  );
});

/** What is said in `recording`, and who wrote it out: a model's name, or the host of a server of your own. */
export const write = Effect.fn("Transcripts.write")(function* (
  models: Models.Interface,
  settings: Settings,
  recording: FileReader.Recording,
) {
  const names = yield* modelsFor(models, settings);

  if (!Array.isReadonlyArrayNonEmpty(names)) {
    return yield* new FileRefused({ why: settings.transcribe === "off" ? "off" : "nobody" });
  }

  const ownServer = yield* models.ownServer;

  const asked = Array.map(names, (name) =>
    models.transcribe(name, recording).pipe(
      Effect.tapError(({ why }) =>
        Effect.logWarning(`${name} didn't write out a recording: ${why}`),
      ),
      Effect.map((text) => ({
        text: text.trim(),
        by: providerOf(name) === "openai" ? Option.getOrElse(ownServer, () => name) : name,
      })),
    ),
  );

  const { text, by } = yield* Effect.firstSuccessOf(asked).pipe(
    Effect.mapError(() => new FileRefused({ why: "unheard" })),
  );

  return text === "" ? yield* new FileRefused({ why: "silent" }) : { text, by };
});

export * as Transcripts from "./transcripts.ts";
