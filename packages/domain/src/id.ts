import { Schema } from "effect";

/** `<prefix>_` followed by a lowercase UUIDv7, so ids say what they point to and sort by creation time. */
export const prefixedUuidV7 = (prefix: string) =>
  new RegExp(`^${prefix}_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`);

/** A branded id schema that can also build an id of its own type from a fresh UUIDv7. */
export const PrefixedId = <const B extends string>(
  prefix: string,
  brand: Parameters<typeof Schema.brand<B>>[0],
) => {
  const schema = Schema.String.pipe(
    Schema.check(Schema.isPattern(prefixedUuidV7(prefix))),
    Schema.brand<B>(brand),
  );

  return Object.assign(schema, {
    fromUuid: (uuidV7: string) => schema.make(`${prefix}_${uuidV7}`),
  });
};
