import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

/** The PDF can't be read: it opens with a password only, or it is damaged. */
export class Unreadable extends Schema.TaggedError<Unreadable, { readonly brand: unique symbol }>()(
  "Unreadable",
  { why: Schema.Literals(["locked", "broken"]) },
) {}

/** What the main thread asks of the worker that reads PDFs. */
export const group = RpcGroup.make(
  /** Answered once the worker has started. */
  Rpc.make("Ready"),
  Rpc.make("Read", {
    payload: { bytes: Schema.Uint8Array },
    success: Schema.Struct({
      pages: Schema.Int,
      /** The text of each page that has some, under its number. */
      text: Schema.String,
      /** The first pages with next to no text, as JPEGs. */
      pictures: Schema.Array(
        Schema.Struct({
          page: Schema.Int,
          width: Schema.Int,
          height: Schema.Int,
          bytes: Schema.Uint8Array,
        }),
      ),
      /** How many more pages have next to no text. */
      unread: Schema.Int,
    }),
    error: Unreadable,
  }),
);

export * as PdfReading from "./pdf-reading.ts";
