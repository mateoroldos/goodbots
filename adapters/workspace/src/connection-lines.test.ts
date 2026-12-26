import { ConnectionId, LineSecretName, Reach, SignsIn } from "@goodbots/domain/connection";
import { Result } from "effect";
import { assert, it } from "vitest";
import { ConnectionLines } from "./connection-lines.ts";

const notes = ConnectionId.make("notes");

const add = (text: string, token?: string) =>
  ConnectionLines.added(
    text,
    notes,
    Reach.cases.Web.make({
      url: "https://n.example/mcp",
      signsIn:
        token === undefined
          ? SignsIn.cases.AsItAsks.make({})
          : SignsIn.cases.Token.make({ name: LineSecretName.make(token) }),
    }),
  );

const turnOn = (text: string) => ConnectionLines.changed(text, notes, "turned on");
const turnOff = (text: string) => ConnectionLines.changed(text, notes, "turned off");
const remove = (text: string) => ConnectionLines.changed(text, notes, "removed");

/** Lines goodbots would write otherwise, around the block. */
const before = "version: 1\n\n\n# Mine.\nmodel: [a/b,   c/d]\n";
const after = "\n\nrules: { SendEmail: never }   # Mine too.\n";

const whole = (block: string) => `${before}${block}${after}`;
const windows = (text: string) => text.replaceAll("\n", "\r\n");

it.each([
  {
    does: "keeps the comments of an empty block",
    edit: add,
    from: "connections:\n  # a: https://a.example\n",
    to: "connections:\n  # a: https://a.example\n  notes: https://n.example/mcp\n",
  },
  {
    does: "adds after the others and the comments under them, as far in as they are",
    edit: (text: string) => add(text, "NOTES_TOKEN"),
    from: "connections:\n    a:\n        command: [bunx,  a]\n        # env: [A_KEY]\n",
    to: "connections:\n    a:\n        command: [bunx,  a]\n        # env: [A_KEY]\n    notes: { url: https://n.example/mcp, token: NOTES_TOKEN }\n",
  },
  {
    does: "adds one with your own client",
    edit: (text: string) =>
      ConnectionLines.added(
        text,
        notes,
        Reach.cases.Web.make({
          url: "https://n.example/mcp",
          signsIn: SignsIn.cases.Client.make({
            id: "mine",
            secret: LineSecretName.make("NOTES_SECRET"),
          }),
        }),
      ),
    from: "connections:\n",
    to: "connections:\n  notes: { url: https://n.example/mcp, client: { id: mine, secret: NOTES_SECRET } }\n",
  },
  {
    does: "fills an empty block",
    edit: add,
    from: "connections: # None yet.\n",
    to: "connections: # None yet.\n  notes: https://n.example/mcp\n",
  },
  {
    does: "adds beside a line goodbots can't read",
    edit: add,
    from: "connections:\n  b: 1\n",
    to: "connections:\n  b: 1\n  notes: https://n.example/mcp\n",
  },
  {
    does: "turns off an address",
    edit: turnOff,
    from: "connections:\n  notes: https://n.example/mcp?a=1,2   # Mine.\n",
    to: 'connections:\n  notes: { url: "https://n.example/mcp?a=1,2", enabled: false }   # Mine.\n',
  },
  {
    does: "turns off a program",
    edit: turnOff,
    from: "connections:\n  notes:\n    command: [bunx,  notes]\n  a: https://a.example\n",
    to: "connections:\n  notes:\n    command: [bunx,  notes]\n    enabled: false\n  a: https://a.example\n",
  },
  {
    does: "turns off one between braces",
    edit: turnOff,
    from: "connections:\n  notes: {url: https://n.example/mcp,  token: NOTES_TOKEN,}\n",
    to: "connections:\n  notes: {url: https://n.example/mcp,  token: NOTES_TOKEN, enabled: false,}\n",
  },
  {
    does: "turns off one that says it is on",
    edit: turnOff,
    from: "connections:\n  notes:\n    enabled: true # Mine.\n    url: https://n.example/mcp\n",
    to: "connections:\n  notes:\n    enabled: false # Mine.\n    url: https://n.example/mcp\n",
  },
  {
    does: "turns on one with only its address",
    edit: turnOn,
    from: "connections:\n  notes: { enabled: false, url: https://n.example/mcp }   # Mine.\n",
    to: "connections:\n  notes: https://n.example/mcp   # Mine.\n",
  },
  {
    does: "turns on one with a token",
    edit: turnOn,
    from: "connections:\n  notes: { url: https://n.example/mcp, token: NOTES_TOKEN, enabled: false }\n",
    to: "connections:\n  notes: { url: https://n.example/mcp, token: NOTES_TOKEN }\n",
  },
  {
    does: "turns on a program",
    edit: turnOn,
    from: "connections:\n  notes:\n    enabled: false\n    command: [bunx,  notes]\n",
    to: "connections:\n  notes:\n    command: [bunx,  notes]\n",
  },
  {
    does: "removes one of two, with the comments in it",
    edit: remove,
    from: "connections:\n  # Work.\n  notes:\n    url: https://n.example/mcp\n    # token: NOTES_TOKEN\n  a: https://a.example\n",
    to: "connections:\n  # Work.\n  a: https://a.example\n",
  },
  {
    does: "removes the last, and keeps one that is commented out",
    edit: remove,
    from: "connections:\n  notes: https://n.example/mcp\n  # b: https://b.example/mcp\n",
    to: "connections:\n  # b: https://b.example/mcp\n",
  },
])("$does, and leaves every other character", ({ edit, from, to }) => {
  assert.deepStrictEqual(edit(whole(from)), Result.succeed(whole(to)));
  assert.deepStrictEqual(edit(windows(whole(from))), Result.succeed(windows(whole(to))));
  assert.deepStrictEqual(edit(`\uFEFF${whole(from)}`), Result.succeed(`\uFEFF${whole(to)}`));
});

it("starts the block at the end of a file without one", () => {
  assert.deepStrictEqual(
    add("model: a/b"),
    Result.succeed("model: a/b\nconnections:\n  notes: https://n.example/mcp\n"),
  );
});

it.each([
  {
    given: "another line points to it",
    refused: turnOff("connections:\n  notes: &n { url: https://n.example/mcp }\n  b: *n\n"),
    says: "Write `enabled: false` in its line yourself.",
  },
  {
    given: "the block is written between braces",
    refused: add("connections: { a: https://a.example }\n"),
    says: "`notes: https://n.example/mcp`",
  },
  {
    given: "the block is a list",
    refused: add("connections:\n  - https://a.example\n"),
    says: "`notes: https://n.example/mcp`",
  },
  {
    given: "it isn't YAML",
    refused: add("model: a/b\nconnections:\n  notes: { url: https://n.example/mcp\n"),
    says: "from line 4 on",
  },
])("leaves a file alone and says what to do when $given", ({ refused, says }) => {
  assert.include(
    Result.match(refused, { onFailure: (why) => why, onSuccess: () => "saved" }),
    says,
  );
});
