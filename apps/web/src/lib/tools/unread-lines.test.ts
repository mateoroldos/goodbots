import { expect, it } from "vitest";
import { unreadLines } from "./unread-lines.ts";

it("gives what is wrong with a connection, or with the whole file, and no other setting's fault", () => {
  const warnings = [undefined, "connections", "connections.notes", "connectionstring", "rules"].map(
    (field) => ({
      field,
      line: 4,
      message: `about ${field ?? "the file"}`,
      hidesRules: false,
      mayHoldSecret: false,
    }),
  );

  expect(unreadLines(warnings).map(({ message, isConnection }) => [message, isConnection])).toEqual(
    [
      ["about the file", false],
      ["about connections", true],
      ["about connections.notes", true],
    ],
  );
});
