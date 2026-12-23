import type { Face } from "@goodbots/domain/face";
import {
  backgrounds,
  clothes,
  eyes,
  faces,
  heads,
  kinds,
  skins,
  tees,
} from "@goodbots/domain/face-parts";
import { Array, Option, Record, Result, Schema } from "effect";

const decodeLines = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

interface Parsed {
  /** None without a block, or when it isn't lines. */
  readonly face: Face | undefined;
  /** What the block says that goodbots can't draw. */
  readonly faults: ReadonlyArray<string>;
}

/**
 * The face an agent's `face:` block draws, and what in it can't be drawn: a part or color goodbots doesn't know, as
 * one a later goodbots has, is left out or drawn as the first of its kind, never at the cost of the agent.
 */
export const parse = (block: typeof Schema.Unknown.Type): Parsed => {
  if (block === undefined || block === null) {
    return { face: undefined, faults: [] };
  }

  const lines = decodeLines(block);

  if (Option.isNone(lines)) {
    return {
      face: undefined,
      faults: ["face: it must hold `part: name` lines, so no face is drawn"],
    };
  }

  const named = <Name extends string>(part: string, names: ReadonlyArray<Name>) =>
    Array.findFirst(names, (name) => Option.contains(Record.get(lines.value, part), name));

  const optional = <Part extends string, Name extends string>(
    part: Part,
    names: ReadonlyArray<Name>,
  ) =>
    Option.match(named(part, names), {
      onNone: () => ({}),
      onSome: (name) => Record.singleton(part, name),
    });

  const kind = Option.getOrElse(named("kind", kinds), () => kinds[0]);

  const known: Readonly<Record<string, ReadonlyArray<string>>> = {
    kind: kinds,
    head: heads,
    eyes,
    face: faces,
    clothes,
    skin: skins[kind],
    tee: tees,
    background: backgrounds,
  };

  /** The parts no face goes without. */
  const drawn: Pick<Face, "kind" | "skin" | "tee" | "background"> = {
    kind,
    skin: Option.getOrElse(named<Face["skin"]>("skin", skins[kind]), () => skins[kind][0]),
    tee: Option.getOrElse(named("tee", tees), () => tees[0]),
    background: Option.getOrElse(named("background", backgrounds), () => backgrounds[0]),
  };

  const faults = Array.filterMap(Record.toEntries(lines.value), ([part, name]) => {
    // An empty line says nothing.
    if (name === null) {
      return Result.failVoid;
    }

    const names = Record.get(known, part);

    if (Option.isNone(names)) {
      return Result.succeed(`face.${part}: a face has no such part, so it does nothing`);
    }

    return Array.some(names.value, (each) => each === name)
      ? Result.failVoid
      : Result.succeed(
          `face.${part}: goodbots draws only ${Array.join(names.value, ", ")}, so it is ${Option.getOrElse(Record.get<string, string>(drawn, part), () => "left out")}`,
        );
  });

  return {
    face: {
      ...drawn,
      ...optional("head", heads),
      ...optional("eyes", eyes),
      ...optional("face", faces),
      ...optional("clothes", clothes),
    },
    faults,
  };
};

export * as WorkspaceFace from "./face.ts";
