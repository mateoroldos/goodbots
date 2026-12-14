import { Record } from "effect";

/** SQLite says "absent" with null; domain schemas say it with a missing key. Decode the result. */
export const withoutNulls = <Row extends Record<string, unknown>>(row: Row) =>
  Record.filter(row, (value) => value !== null);
