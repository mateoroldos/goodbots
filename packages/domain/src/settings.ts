import { DateTime, Schema } from "effect";
import { Connection } from "./connection.ts";
import { InstallRules } from "./rule.ts";
import { Text } from "./text.ts";

/** A model's name as `provider/model`. */
export const ModelName = Text.check(Schema.isPattern(/^[^/\s]+\/\S+$/));

/** The `model` setting as the file writes it: one model, or several, each next one answering when the one before fails. */
export const Model = Schema.Union([ModelName, Schema.NonEmptyArray(ModelName)]);

/** Something `goodbots.yaml` says that you should know: a line goodbots couldn't use, or a protection turned off. */
export const Warning = Schema.Struct({
  /** The setting's name; none when the whole file is at fault. */
  field: Schema.UndefinedOr(Schema.String),
  /** The line it is on, counted from 1, when the file says. */
  line: Schema.UndefinedOr(Schema.Int),
  message: Schema.String,
  /** Whether it may hold a rule goodbots can't tell, which makes the install's rules `unreadable`. */
  hidesRules: Schema.Boolean,
  /** Whether a secret may be written there, as goodbots can't tell what it is: no version holds the file until it is fixed. */
  mayHoldSecret: Schema.Boolean,
});

export type Warning = typeof Warning.Type;

/** The install's settings as they apply: `goodbots.yaml` over the defaults. */
export const Settings = Schema.Struct({
  /** The models an agent thinks with when its file names none, in the order to try them. */
  model: Schema.NonEmptyArray(Text),
  /** Whether a `model:` line added to the file would apply: it holds none, and goodbots can read it. */
  isModelOpen: Schema.Boolean,
  /**
   * The models that name a new thread from its first message, in the order to try them, or `off` for none. Unset,
   * the thread's agent's own models name it.
   */
  titleModel: Schema.optionalKey(Schema.Union([Schema.Literal("off"), Schema.NonEmptyArray(Text)])),
  /**
   * The models that write out a recording you send, in the order to try them, or `off` for none. Unset, a provider
   * goodbots has a key for.
   */
  transcribe: Schema.optionalKey(Schema.Union([Schema.Literal("off"), Schema.NonEmptyArray(Text)])),
  /** The zone a new schedule's times are in. Unset, the machine's. */
  timezone: Schema.optionalKey(Schema.TimeZoneNamedFromString),
  /** The install's rule per tool, for every agent whose file has no line for that tool. */
  rules: InstallRules,
  /** The services agents get tools from, in the order written. */
  connections: Schema.Array(Connection),
  warnings: Schema.Array(Warning),
});

export type Settings = typeof Settings.Type;

/** Your time zone: the one in `goodbots.yaml`, or else the machine's. */
export const zoneOf = ({ timezone }: Pick<Settings, "timezone">) =>
  timezone ?? DateTime.zoneMakeLocal();

/** The model an install thinks with until `goodbots.yaml` names another. */
export const defaultModel = "anthropic/claude-opus-5-5";
