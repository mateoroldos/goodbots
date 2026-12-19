import { Schema } from "effect";
import { Text } from "./text.ts";

/** A model's name as `provider/model`. */
const ModelName = Text.check(Schema.isPattern(/^[^/\s]+\/\S+$/));

/** The `model` setting as the file writes it: one model, or several, each next one answering when the one before fails. */
export const Model = Schema.Union([ModelName, Schema.NonEmptyArray(ModelName)]);

/** A line of `goodbots.yaml` goodbots couldn't use, so the setting took its default. */
export const Warning = Schema.Struct({
  /** The setting's name; none when the whole file is at fault. */
  field: Schema.UndefinedOr(Schema.String),
  /** The line it is on, counted from 1, when the file says. */
  line: Schema.UndefinedOr(Schema.Int),
  message: Schema.String,
});

export type Warning = typeof Warning.Type;

/** The install's settings as they apply: `goodbots.yaml` over the defaults. */
export const Settings = Schema.Struct({
  /** The models an agent thinks with when its file names none, in the order to try them. */
  model: Schema.NonEmptyArray(Text),
  warnings: Schema.Array(Warning),
});

export type Settings = typeof Settings.Type;

/** The model an install thinks with until `goodbots.yaml` names another. */
export const defaultModel = "anthropic/claude-opus-5-5";
