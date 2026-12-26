import type { connectKey } from "#lib/models/models.remote.ts";

/** A provider that answered once you connected it. */
export type ConnectedProvider = Extract<
  NonNullable<ReturnType<typeof connectKey.for>["result"]>,
  { readonly _tag: "Connected" }
>;
