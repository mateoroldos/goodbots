import { Schema } from "effect";

/** The format this goodbots reads, as a file's `version:` says it. */
export const version = 1;

/** The settings a file can have. */
const Name = Schema.Literals([
  "version",
  "model",
  "titleModel",
  "transcribe",
  "timezone",
  "rules",
  "connections",
]);

export type Name = typeof Name.Type;

export const isName = Schema.is(Name);

export const isVersion = Schema.is(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)));

/** Whether a file's `version:` is of a later goodbots, which may know more settings. */
export const isLater = Schema.is(Schema.Int.check(Schema.isGreaterThan(version)));

export * as SettingsFormat from "./settings-format.ts";
