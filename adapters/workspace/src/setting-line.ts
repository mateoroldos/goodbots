import { Array, Option } from "effect";
import { isMap, isScalar, parseDocument, stringify } from "yaml";
import type { SettingsFormat } from "./settings-format.ts";

/**
 * `text` with the setting `name` holding `given`, all else as it is: in place of the one it holds, else as a last line.
 * None when it holds something other than one value there, such as a list of models, whose order you chose.
 */
export const written = (
  text: string,
  name: SettingsFormat.Name,
  given: string,
): Option.Option<string> => {
  const { contents } = parseDocument(text, { logLevel: "error" });
  const value = stringify(given, { lineWidth: 0 }).trimEnd();

  const pair = isMap(contents)
    ? Array.findFirst(contents.items, ({ key }) => isScalar(key) && key.value === name)
    : Option.none();

  if (Option.isSome(pair)) {
    const { value: held } = pair.value;

    return isScalar(held) && held.range
      ? Option.some(text.slice(0, held.range[0]) + value + text.slice(held.range[1]))
      : Option.none();
  }

  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const start = text.endsWith("\n") ? "" : newline;

  return Option.some(`${text}${start}${name}: ${value}${newline}`);
};

export * as SettingLine from "./setting-line.ts";
