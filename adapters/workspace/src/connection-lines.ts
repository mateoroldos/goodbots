import type {
  Connection,
  ConnectionEdit,
  ConnectionId,
  WebReach,
} from "@goodbots/domain/connection";
import { SignsIn } from "@goodbots/domain/connection";
import { Array, Equal, Option, Predicate, Record, Result, String } from "effect";
import type { Pair, YAMLMap } from "yaml";
import { isMap, isNode, isScalar, LineCounter, parseDocument, stringify } from "yaml";
import { WorkspaceConnections } from "./connections.ts";
import { Yaml } from "./yaml.ts";

/** One line, whatever it holds. */
const oneLine = { collectionStyle: "flow", lineWidth: 0 } as const;

/** The line that connects `id` to `reach`, as you would write it under `connections:`. */
export const lineOf = (id: ConnectionId, { url, signsIn }: WebReach) => {
  const line = SignsIn.match(signsIn, {
    AsItAsks: () => stringify(url, oneLine),
    Token: ({ name }) => stringify({ url, token: name }, oneLine),
    Client: ({ id, secret }) => stringify({ url, client: { id, secret } }, oneLine),
  });

  return `${id}: ${line.trimEnd()}`;
};

const newlineIn = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

const startOfLine = (text: string, at: number) => text.lastIndexOf("\n", at - 1) + 1;

const endOfLine = (text: string, at: number) => {
  const end = text.indexOf("\n", at);

  return end === -1 ? text.length : end;
};

/** `line` as a line of its own after the one `at` is in. */
const lineAfter = (text: string, at: number, line: string) => {
  const end = endOfLine(text, at);
  const cut = text[end - 1] === "\r" ? end - 1 : end;

  return `${text.slice(0, cut)}${newlineIn(text)}${line}${text.slice(cut)}`;
};

/** Where the comments end that follow the line `at` is in and stand at least `indent` in. */
const pastComments = (text: string, at: number, indent: number) => {
  let last = at;

  for (let from = endOfLine(text, at) + 1; from < text.length; from = endOfLine(text, from) + 1) {
    const line = text.slice(from, endOfLine(text, from));
    const spaces = /^( *)#/.exec(line)?.[1];

    if (spaces !== undefined && spaces.length >= indent) {
      last = from;
    } else if (String.isNonEmpty(line.trim())) {
      break;
    }
  }

  return last;
};

/** Where a pair's text starts and ends, without what follows it. */
const spanOf = (text: string, { key, value }: Pair) =>
  isNode(key) && key.range && isNode(value) && value.range
    ? Option.some({
        start: key.range[0],
        value: value.range[0],
        end: text.slice(0, value.range[1]).trimEnd().length,
      })
    : Option.none();

/** How far in `at` stands, when only spaces stand before it on its line. */
const indentAt = (text: string, at: number) =>
  Option.liftPredicate((before: string) => /^ *$/.test(before))(
    text.slice(startOfLine(text, at), at),
  );

const pairOf = (map: YAMLMap, name: string) =>
  Array.findFirst(map.items, ({ key }) => isScalar(key) && key.value === name);

/** `line` as the last of a block. */
const withLine = (text: string, map: YAMLMap, line: string) =>
  Option.gen(function* () {
    const first = yield* Option.flatMap(Array.head(map.items), (pair) => spanOf(text, pair));
    const last = yield* Option.flatMap(Array.last(map.items), (pair) => spanOf(text, pair));
    const indent = yield* indentAt(text, first.start);

    return lineAfter(text, pastComments(text, last.end - 1, indent.length), `${indent}${line}`);
  });

/** `text` without the lines of `pair`, one of a block. */
const withoutLines = (text: string, pair: Pair) =>
  Option.gen(function* () {
    const { start, end } = yield* spanOf(text, pair);
    const indent = yield* indentAt(text, start);
    const last = pastComments(text, end - 1, indent.length + 1);

    return text.slice(0, startOfLine(text, start)) + text.slice(endOfLine(text, last) + 1);
  });

const sectionOf = (text: string) => {
  const { contents } = parseDocument(text, { logLevel: "error" });

  return isMap(contents) ? pairOf(contents, "connections") : Option.none();
};

/** `text` with `line` under `connections:`. */
const withConnection = (text: string, line: string) =>
  Option.match(sectionOf(text), {
    onNone: () => {
      const newline = newlineIn(text);
      const start = text === "" || text.endsWith("\n") ? "" : newline;

      return Option.some(`${text}${start}connections:${newline}  ${line}${newline}`);
    },
    onSome: ({ key, value }) => {
      if (isMap(value)) {
        return value.flow === true ? Option.none() : withLine(text, value, line);
      }

      return isNode(key) && key.range && isScalar(value) && value.value === null
        ? Option.some(lineAfter(text, pastComments(text, key.range[1], 1), `  ${line}`))
        : Option.none();
    },
  });

/** `text` with the connection of `pair` turned off. */
const turnedOff = (text: string, pair: Pair) =>
  Option.gen(function* () {
    const whole = yield* spanOf(text, pair);

    const put = (value: string, { value: from, end }: typeof whole) =>
      text.slice(0, from) + value + text.slice(end);

    if (isScalar(pair.value)) {
      return put(stringify({ url: pair.value.value, enabled: false }, oneLine).trimEnd(), whole);
    }

    const map = yield* Option.liftPredicate(isMap)(pair.value);
    const enabled = Option.flatMap(pairOf(map, "enabled"), (pair) => spanOf(text, pair));

    if (Option.isSome(enabled)) {
      return put("false", enabled.value);
    }

    if (map.flow !== true) {
      return yield* withLine(text, map, "enabled: false");
    }

    const { end } = yield* Option.flatMap(Array.last(map.items), (pair) => spanOf(text, pair));

    return `${text.slice(0, end)}, enabled: false${text.slice(end)}`;
  });

/** `text` with the connection of `pair` turned on: without its `enabled`, and as its address alone when that is all it has. */
const turnedOn = (text: string, pair: Pair) =>
  Option.gen(function* () {
    const { value } = pair;

    if (!isMap(value) || !value.has("enabled")) {
      return text;
    }

    const at = yield* Array.findFirstIndex(
      value.items,
      ({ key }) => isScalar(key) && key.value === "enabled",
    );

    const enabled = yield* Array.get(value.items, at);

    if (value.flow !== true) {
      return yield* withoutLines(text, enabled);
    }

    const whole = yield* spanOf(text, pair);
    const url = Option.flatMap(pairOf(value, "url"), (pair) => spanOf(text, pair));

    // Over more lines there can be comments to keep.
    if (
      Option.isSome(url) &&
      value.items.length === 2 &&
      !text.slice(whole.value, whole.end).includes("\n")
    ) {
      return (
        text.slice(0, whole.value) +
        text.slice(url.value.value, url.value.end) +
        text.slice(whole.end)
      );
    }

    const { start, end } = yield* spanOf(text, enabled);
    const before = Option.flatMap(Array.get(value.items, at - 1), (pair) => spanOf(text, pair));
    const after = Option.flatMap(Array.get(value.items, at + 1), (pair) => spanOf(text, pair));

    return Option.isSome(before)
      ? text.slice(0, before.value.end) + text.slice(end)
      : text.slice(0, start) + text.slice(Option.isSome(after) ? after.value.start : end);
  });

/** All `text` sets but the connection `id`, to see that an edit touched nothing else. */
const othersIn = (text: string, id: ConnectionId) => {
  const document = parseDocument(text, { intAsBigInt: true, logLevel: "error" });

  return Option.filter(Yaml.valueOf(document, document.contents), () =>
    document.errors.every(({ code }) => code === "DUPLICATE_KEY"),
  ).pipe(
    Option.map((value) => {
      const all = Predicate.isReadonlyObject(value) ? value : {};
      const section = all["connections"];

      return {
        ...all,
        connections: Predicate.isReadonlyObject(section) ? Record.remove(section, id) : {},
      };
    }),
  );
};

/** Why `text` can't be edited, when a line of it is to blame, or that it is written in a way goodbots can't edit. */
const reasonIn = (text: string) => {
  const lines = new LineCounter();
  const { errors } = parseDocument(text, { lineCounter: lines, logLevel: "error" });
  const broken = Array.findFirst(errors, ({ code }) => code !== "DUPLICATE_KEY");

  return Option.match(broken, {
    onSome: ({ pos: [at] }) =>
      `goodbots.yaml isn't YAML from line ${lines.linePos(at).line} on, so nothing was saved. Fix that line first.`,
    onNone: () =>
      "goodbots can't change goodbots.yaml the way it is written there, so nothing was saved.",
  });
};

const connectionsIn = (text: string) => {
  const lines = new LineCounter();

  return WorkspaceConnections.read(
    parseDocument(text, { lineCounter: lines, logLevel: "error" }),
    lines,
  ).connections;
};

/** Whether `text` has a line under `connections:` for `id`, one goodbots can't read included. */
export const has = (text: string, id: ConnectionId) =>
  parseDocument(text, { logLevel: "error" }).hasIn(["connections", id]);

/** `next`, once it reads as `text` but for the connection `id`, and gives `connections`. */
const checked = (
  text: string,
  next: Option.Option<string>,
  id: ConnectionId,
  connections: ReadonlyArray<Connection>,
) => {
  const others = othersIn(text, id);

  return Option.filter(
    next,
    (next) =>
      Option.isSome(others) &&
      Equal.equals(othersIn(next, id), others) &&
      Equal.equals(connectionsIn(next), connections),
  );
};

/** `text` with a line that connects `id` to `reach`, and all else as it was, or why it can't be. */
export const added = (text: string, id: ConnectionId, reach: WebReach) => {
  const line = lineOf(id, reach);

  return Result.fromOption(
    checked(text, withConnection(text, line), id, [
      ...connectionsIn(text),
      { id, enabled: true, reach },
    ]),
    () => `${reasonIn(text)} The line to write under connections: is \`${line}\``,
  );
};

const byHand: Record<ConnectionEdit, string> = {
  "turned on": "Take `enabled: false` out of its line yourself.",
  "turned off": "Write `enabled: false` in its line yourself.",
  removed: "Take its line out yourself.",
};

/** `text` with the lines of the connection `id` changed, and all else as it was, or why it can't be. */
export const changed = (text: string, id: ConnectionId, edit: ConnectionEdit) => {
  const connections = connectionsIn(text);

  const next = Option.flatMap(sectionOf(text), ({ value }) =>
    isMap(value)
      ? Option.flatMap(pairOf(value, id), (pair) =>
          edit === "removed"
            ? withoutLines(text, pair)
            : (edit === "turned on" ? turnedOn : turnedOff)(text, pair),
        )
      : Option.none(),
  );

  const after =
    edit === "removed"
      ? Array.filter(connections, (one) => one.id !== id)
      : Array.map(connections, (one) =>
          one.id === id ? { ...one, enabled: edit === "turned on" } : one,
        );

  return Result.fromOption(
    checked(text, next, id, after),
    () => `${reasonIn(text)} ${byHand[edit]}`,
  );
};

export * as ConnectionLines from "./connection-lines.ts";
