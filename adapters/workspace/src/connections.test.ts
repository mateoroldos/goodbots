import { assert, it } from "@effect/vitest";
import { ConnectionId, LineSecretName, Reach, SignsIn } from "@goodbots/domain/connection";
import { WorkspaceSettings } from "./settings.ts";

it("reads a web address, one with a token, one with your own client, and a program", () => {
  const { connections, warnings } = WorkspaceSettings.parse(`
connections:
  linear: https://mcp.linear.app/mcp
  github: { url: https://api.githubcopilot.com/mcp/, token: GITHUB_TOKEN, enabled: false }
  gmail:
    url: https://gmailmcp.googleapis.com/mcp/v1self
    client: { id: 123-abc.apps.googleusercontent.com, secret: GOOGLE_CLIENT_SECRET }
  files: { command: [bunx, some-server, --header, "Authorization: Bearer \${FILES_KEY}"], env: [FILES_KEY] }
`);

  assert.deepStrictEqual(warnings, []);
  assert.deepStrictEqual(connections, [
    {
      id: ConnectionId.make("linear"),
      enabled: true,
      reach: Reach.cases.Web.make({
        url: "https://mcp.linear.app/mcp",
        signsIn: SignsIn.cases.AsItAsks.make({}),
      }),
    },
    {
      id: ConnectionId.make("github"),
      enabled: false,
      reach: Reach.cases.Web.make({
        url: "https://api.githubcopilot.com/mcp/",
        signsIn: SignsIn.cases.Token.make({ name: LineSecretName.make("GITHUB_TOKEN") }),
      }),
    },
    {
      id: ConnectionId.make("gmail"),
      enabled: true,
      reach: Reach.cases.Web.make({
        url: "https://gmailmcp.googleapis.com/mcp/v1self",
        signsIn: SignsIn.cases.Client.make({
          id: "123-abc.apps.googleusercontent.com",
          secret: LineSecretName.make("GOOGLE_CLIENT_SECRET"),
        }),
      }),
    },
    {
      id: ConnectionId.make("files"),
      enabled: true,
      reach: Reach.cases.Program.make({
        command: ["bunx", "some-server", "--header", "Authorization: Bearer ${FILES_KEY}"],
        env: [LineSecretName.make("FILES_KEY")],
      }),
    },
  ]);
});

const secret = "sk-placeholder-not-a-key";

it.each([
  {
    given: "a client's secret itself",
    line: `{ url: https://a.example/mcp, client: { id: mine, secret: ${secret} } }`,
    says: "`client`",
  },
  {
    given: "a client's secret in place of its id",
    line: `{ url: https://a.example/mcp, client: { id: GOCSPX-${secret} } }`,
    says: "`client`",
  },
  {
    given: "a token itself",
    line: `{ url: https://a.example/mcp, token: ${secret} }`,
    says: "token",
  },
  {
    given: "a secret under a name goodbots doesn't know",
    line: `{ url: https://a.example, key: ${secret} }`,
    says: "only",
  },
  { given: "a program's secret itself", line: `{ command: [a], env: [${secret}] }`, says: "env" },
  {
    given: "a header",
    line: `{ url: https://a.example, headers: { Authorization: ${secret} } }`,
    says: "only",
  },
  {
    given: "a secret among a program's words",
    line: `{ command: [a, --api-key, ${secret}] }`,
    says: "`env`",
  },
  {
    given: "a secret set in a program's words",
    line: `{ command: [env, API_KEY=${secret}, a] }`,
    says: "`env`",
  },
  ...[
    "postgresql://user:SECRET@localhost/db",
    "https://SECRET@x.example/mcp",
    "https://x.example/mcp?profile=a&api_key=SECRET",
    "FOO=1 API_KEY=SECRET server",
    '{"apiKey": "SECRET"}',
    "API_KEY=${SOME_KEY}SECRET",
  ].map((word) => ({
    given: `the program's word ${word}`,
    line: `{ command: [a, ${JSON.stringify(word.replace("SECRET", secret))}] }`,
    says: "`env`",
  })),
  { given: "a password in the address", line: `https://me:${secret}@a.example/mcp`, says: "url" },
  { given: "a key in the address", line: `https://a.example/mcp?apiKey=${secret}`, says: "url" },
  {
    given: "a token hidden by a second one",
    line: `{ url: https://a.example, token: ${secret}, token: A_TOKEN }`,
    says: "twice",
  },
  {
    given: "an address and a program",
    line: `{ url: https://a.example, command: [a] }`,
    says: "command",
  },
  {
    given: "a header with a token",
    line: `{ command: [npx, mcp-remote, https://a.example, --header, "Authorization: Bearer ${secret}"] }`,
    says: "secret",
  },
  {
    given: "a bearer under another name",
    line: `{ command: [some-server, "X-Sign-In: Bearer ${secret}"] }`,
    says: "secret",
  },
  {
    given: "goodbots' own token",
    line: "{ url: https://a.example, token: GOODBOTS_API_TOKEN }",
    says: "goodbots itself uses",
  },
  {
    given: "a model provider's key",
    line: "{ command: [a], env: [A_KEY, ANTHROPIC_API_KEY] }",
    says: "goodbots itself uses",
  },
  {
    given: "goodbots' own token as a client's secret",
    line: "{ url: https://a.example, client: { id: goodbots, secret: GOODBOTS_API_TOKEN } }",
    says: "goodbots itself uses",
  },
  { given: "a program as one line", line: "{ command: bunx some-server }", says: "list" },
  { given: "nothing", line: "", says: "address" },
])("refuses $given without repeating it, and reads the others", ({ line, says }) => {
  const { connections, warnings } = WorkspaceSettings.parse(
    `model: a/b\nconnections:\n  bad: ${line}\n  linear: https://mcp.linear.app/mcp\n`,
  );

  assert.deepStrictEqual(
    connections.map(({ id }) => id),
    [ConnectionId.make("linear")],
  );
  assert.deepStrictEqual(
    warnings.map(({ field, line }) => [field, line]),
    [["connections.bad", 3]],
  );
  assert.include(warnings[0]?.message, says);
  assert.notInclude(warnings[0]?.message, secret);
});

it.each([
  { given: "a list", text: `connections: [${secret}]\n` },
  {
    given: "two blocks",
    text: `connections:\n  a: https://a.example\nconnections:\n  a: ${secret}\n`,
  },
  { given: "a name that isn't one", text: `connections:\n  ${secret}_: https://a.example\n` },
])("uses none of $given, and says so without repeating it", ({ text }) => {
  const { connections, warnings } = WorkspaceSettings.parse(text);

  assert.deepStrictEqual(connections, []);
  assert.deepStrictEqual(
    warnings.map(({ field }) => field),
    ["connections"],
  );
  assert.notInclude(warnings[0]?.message, secret);
});

it("refuses a connection written too far left, where a secret would go unseen", () => {
  const { warnings } = WorkspaceSettings.parse(
    `connections:\nlinear:\n  url: https://a.example\n  token: ${secret}\n`,
  );

  assert.deepStrictEqual(
    warnings.map(({ field, line }) => [field, line]),
    [["linear", 2]],
  );
  assert.notInclude(warnings[0]?.message, secret);
});

it.each([
  { given: "text that isn't YAML", text: `conections:\n  a: { token: ${secret}\n`, line: 3 },
  { given: "a secret alone", text: `${secret}\n`, line: undefined },
  { given: "a secret as a setting's name", text: `model: a/b\n${secret}: x\n`, line: 2 },
])("refuses $given, without repeating it", ({ text, line }) => {
  const { warnings } = WorkspaceSettings.parse(text);

  assert.deepStrictEqual(
    warnings.map(({ field, line }) => [field, line]),
    [[undefined, line]],
  );
  assert.notInclude(warnings[0]?.message, secret);
});

it.each([
  "postgresql://${DB_USER}:${DB_PASSWORD}@localhost/db",
  "git+ssh://git@git.example/some-server",
  "http://auth:8080/mcp",
  "https://x.example/mcp?api_key=${X_KEY}&profile=a",
  '{"apiKey": "${X_KEY}"}',
])("takes the program's word %s, which holds no secret", (word) => {
  const { warnings } = WorkspaceSettings.parse(
    `connections:\n  a: { command: [b, ${JSON.stringify(word)}] }\n`,
  );

  assert.deepStrictEqual(warnings, []);
});

it("keeps the YAML reader from printing a token between braces", async () => {
  const printed: Array<string> = [];
  const listener = ({ message }: Error) => printed.push(message);

  process.on("warning", listener);
  WorkspaceSettings.parse(`connections:\n  a: { token: {{ ${secret} }} }\n`);

  // Node's own warnings come after the code that caused them.
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

  process.off("warning", listener);

  assert.deepStrictEqual(printed, []);
});

it.each([
  { given: "no connections", text: "model: a/b\n" },
  { given: "an empty block", text: "connections:\n" },
  { given: "only a comment", text: "# connections: none yet\n" },
])("reads $given as none, without a warning", ({ text }) => {
  const { connections, warnings } = WorkspaceSettings.parse(text);

  assert.deepStrictEqual({ connections, warnings }, { connections: [], warnings: [] });
});
