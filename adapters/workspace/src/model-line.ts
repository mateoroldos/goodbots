import { Array, Option } from "effect";
import { isMap, isScalar, parseDocument, stringify } from "yaml";

/**
 * `text` with `model:` naming `model`, all else as it is: in place of the one it names, else as a last line. None when
 * it holds something other than one model there, such as a list, whose order you chose.
 */
export const written = (text: string, model: string): Option.Option<string> => {
  const { contents } = parseDocument(text, { logLevel: "error" });
  const value = stringify(model, { lineWidth: 0 }).trimEnd();

  const pair = isMap(contents)
    ? Array.findFirst(contents.items, ({ key }) => isScalar(key) && key.value === "model")
    : Option.none();

  if (Option.isSome(pair)) {
    const { value: named } = pair.value;

    return isScalar(named) && named.range
      ? Option.some(text.slice(0, named.range[0]) + value + text.slice(named.range[1]))
      : Option.none();
  }

  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const start = text.endsWith("\n") ? "" : newline;

  return Option.some(`${text}${start}model: ${value}${newline}`);
};

export * as ModelLine from "./model-line.ts";
