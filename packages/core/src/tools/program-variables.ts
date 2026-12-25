import { Config, Effect, Record } from "effect";

/** The variables a program needs to find others, your files and your language. No key of goodbots' is among them. */
const names = ["PATH", "HOME", "LANG", "TZ", "TMPDIR"];

/** What every program goodbots runs is given, as goodbots has it. */
export const current = Config.all(
  Record.fromIterableWith(names, (name) => [name, Config.option(Config.String(name))]),
).pipe(Effect.map(Record.getSomes), Effect.orDie);

export * as ProgramVariables from "./program-variables.ts";
