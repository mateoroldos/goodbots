import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

/** The page is nested deeper than the converter reads in reasonable time. */
export class TooDeep extends Schema.TaggedError<TooDeep, { readonly brand: unique symbol }>()(
  "TooDeep",
  {},
) {}

/** What the main thread asks of the worker that converts pages. */
export const group = RpcGroup.make(
  /** Answered once the worker has started, which on a busy machine takes longer than most pages. */
  Rpc.make("Ready"),
  Rpc.make("Convert", {
    payload: { html: Schema.String, url: Schema.String },
    /** Markdown of the page's main content and its title; both empty when the page gave nothing. */
    success: Schema.Struct({ content: Schema.String, title: Schema.String }),
    error: TooDeep,
  }),
);

export * as Conversion from "./conversion.ts";
