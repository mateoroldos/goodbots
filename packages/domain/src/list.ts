import { Array, Schema } from "effect";

/**
 * One to `most` of `item`. Not a `NonEmptyArray`, which a strict provider is sent as an object with the keys `0` and
 * `__rest__`: this one is a plain list to every model.
 */
export const listOf = <Item extends Schema.Constraint>(item: Item, most: number) =>
  Schema.Array(item)
    .check(Schema.isBetweenLength(1, most))
    .pipe(Schema.refine(Array.isReadonlyArrayNonEmpty));
