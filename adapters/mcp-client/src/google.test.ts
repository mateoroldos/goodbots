import { assert, it } from "@effect/vitest";
import { Google } from "./google.ts";

const wholeMailbox = "https://mail.google.com/";

it("asks Gmail for what its guide names, whatever the server lists, and any other service for its own", () => {
  assert.deepStrictEqual(Google.scopesAt("gmailmcp.googleapis.com", [wholeMailbox]), [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.settings.basic",
  ]);
  assert.deepStrictEqual(Google.scopesAt("mcp.notes.example", ["read"]), ["read"]);
});
