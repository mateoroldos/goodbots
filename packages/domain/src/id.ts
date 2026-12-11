/** `<prefix>_` followed by a lowercase UUIDv7, so ids say what they point to and sort by creation time. */
export const prefixedUuidV7 = (prefix: string) =>
  new RegExp(`^${prefix}_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`);
