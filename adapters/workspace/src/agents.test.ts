import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import { AgentDraft, AgentId } from "@goodbots/domain/agent";
import {
  Array,
  Effect,
  FileSystem,
  Layer,
  Logger,
  Option,
  Path,
  Record,
  Schema,
  Stream,
  String,
} from "effect";
import { WorkspaceAgents } from "./agents.ts";

const files: Record<string, string> = {
  "workspace/agents/randal.md": "---\nname: Randal\n---\n\nYou plan trips.\n",
  "workspace/agents/windows.md": "---\r\nname: Win\r\n---\r\nHi.\r\n",
  "workspace/agents/Trip planner.md": "---\nname: Trip planner\n---\nNot an id.",
  "workspace/agents/broken.md": "---\nname: [unclosed\n---\n",
  "workspace/agents/notes.txt": "not an agent",
  "workspace/agents/careful.md":
    "---\nname: Careful\nrules:\n  SetProjectStatus: ask\n  SendEmail: never\n  create-invoice: ask\n  forget: never\n---\nHi.\n",
  "workspace/tools/create-invoice.ts": "",
  "workspace/tools/forget.ts": "",
  "workspace/agents/mila.md":
    "---\nname: Mila\nface:\n  kind: alien\n  head: crown\n  eyes: visor\n  skin: tan\n  clothes:\n  wings: big\n---\nHi.\n",
  "workspace/agents/plain.md":
    "---\nname: Plain\nface: pretty\nmodle: test/first\nmood:\n  calm: true\n---\nHi.\n",
  "workspace/agents/torn.md":
    "---\nname: Torn\nrules:\n  Forget: never\n  Forget: allow\n---\nHi.\n",
  "workspace/agents/same.md": '---\nname: Same\nrules:\n  1: never\n  "1": allow\n---\nHi.\n',
  "workspace/agents/twin.md":
    "---\nname: Twin\nrules:\n  &f Forget: never\n  *f : allow\n---\nHi.\n",
  "workspace/agents/merged.md":
    "---\nname: Merged\nrules:\n  <<: [{ Forget: allow }, { Forget: never }]\n---\nHi.\n",
  "workspace/agents/merges.md":
    "---\n<<: { rules: { Forget: never } }\nname: Merges\nrules:\n  Remember: ask\n---\nHi.\n",
  "workspace/agents/tagged.md":
    "---\nname: Tagged\nrules:\n  !!merge <<: [{ Forget: allow }, { Forget: never }]\n---\nHi.\n",
  "workspace/agents/ordered.md": "---\nname: Ordered\nrules: !!omap\n  - Forget: never\n---\nHi.\n",
  "workspace/agents/set.md": "---\nname: Set\nrules: !!set\n  ? Forget\n---\nHi.\n",
  "workspace/agents/marked.md": "\uFEFF---\nname: Marked\n---\nHi.\n",
  "workspace/agents/vague.md": "---\nname: Vague\nrules:\n  SendEmail: sometimes\n---\nHi.\n",
};

/** The files above in a folder of their own. */
const workspace = Layer.unwrap(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();

    yield* fileSystem.makeDirectory(path.join(root, "workspace", "agents"), { recursive: true });
    yield* fileSystem.makeDirectory(path.join(root, "workspace", "tools"));
    yield* Effect.forEach(Record.toEntries(files), ([file, content]) =>
      fileSystem.writeFileString(path.join(root, file), content),
    );

    return WorkspaceAgents.layer({ folder: path.join(root, "workspace") });
  }),
).pipe(Layer.provide(BunServices.layer));

it.effect(
  "names each agent by its file, skipping files that don't parse, hold a line twice, merge another block or aren't named as an id",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const randal = yield* agents.get(AgentId.make("randal"));

      assert.deepStrictEqual(
        Array.map(yield* agents.list, ({ id, name }) => [id, name]),
        [
          ["careful", "Careful"],
          ["marked", "Marked"],
          ["mila", "Mila"],
          ["plain", "Plain"],
          ["randal", "Randal"],
          ["windows", "Win"],
        ],
      );
      assert.strictEqual(randal.instructions, "You plan trips.");
    }).pipe(Effect.provide(workspace)),
);

it.effect(
  "reads an agent's rule per tool, and skips a file whose rule isn't allow, ask-after-outside, ask or never",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const careful = yield* agents.get(AgentId.make("careful"));

      const vague = yield* Effect.flip(agents.get(AgentId.make("vague")));

      assert.deepStrictEqual(careful.agent.rules, {
        SetProjectStatus: "ask",
        SendEmail: "never",
        "create-invoice": "ask",
        forget: "never",
      });
      assert.strictEqual(vague._tag, "AgentNotFound");
    }).pipe(Effect.provide(workspace)),
);

it.effect("answers AgentNotFound for an id no file has", () =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;

    const error = yield* Effect.flip(agents.get(AgentId.make("stranger")));

    assert.strictEqual(error._tag, "AgentNotFound");
  }).pipe(Effect.provide(workspace)),
);

it.effect(
  "draws the parts of a face goodbots knows, and reads the agent whatever its face says",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const mila = yield* agents.get(AgentId.make("mila"));
      const plain = yield* agents.get(AgentId.make("plain"));

      assert.deepStrictEqual(mila.agent.face, {
        kind: "alien",
        eyes: "visor",
        skin: "lime",
        tee: "grey",
        background: "orange",
      });
      assert.deepStrictEqual(plain.agent, { id: AgentId.make("plain"), name: "Plain" });
    }).pipe(Effect.provide(workspace)),
);

it.effect(
  "logs once each line of an agent's file that does nothing, however often it is read",
  () => {
    const logged: Array<unknown> = [];

    const logger = Logger.make(({ message }) => {
      logged.push(message);
    });

    return Effect.gen(function* () {
      const agents = yield* Agents.Service;

      yield* agents.list;
      yield* agents.list;

      assert.deepStrictEqual(
        Array.filter(logged.flat(), (line) => `${line}`.startsWith("agents/")),
        [
          [
            `agents/careful.md, rules.SendEmail: ${WorkspaceAgents.noTool}`,
            "agents/mila.md, face.head: goodbots draws only cap, beanie, headphones, afro, mohawk, longhair, bun, cowboy, propeller, so it is left out",
            "agents/mila.md, face.skin: goodbots draws only lime, mint, sky, violet, silver, moss, so it is lime",
            "agents/mila.md, face.wings: a face has no such part, so it does nothing",
            "agents/plain.md, modle: goodbots doesn't know this line, so it does nothing",
            "agents/plain.md, mood: goodbots doesn't know this line, so it does nothing",
            "agents/plain.md, face: it must hold `part: name` lines, so no face is drawn",
          ].join("\n"),
        ],
      );
    }).pipe(Effect.provide(workspace), Effect.provide(Logger.layer([logger])));
  },
);

/** A workspace with no agents yet: a test that runs a hundred times shouldn't read the files above each time. */
const empty = Layer.unwrap(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return WorkspaceAgents.layer({ folder: yield* fileSystem.makeTempDirectoryScoped() });
  }),
).pipe(Layer.provide(BunServices.layer));

it.effect.prop(
  "reads back an agent it created as you wrote it, whatever its name and instructions hold",
  // A file holds no half of a character.
  [
    AgentDraft.check(
      Schema.makeFilter((draft) => !/\p{Cs}/u.test(`${draft.name}${draft.instructions}`)),
    ),
  ],
  ([draft]) =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;
      const id = AgentId.make("new");

      yield* agents.create(id, draft);

      const { instructions, ...rest } = draft;
      const read = yield* agents.get(id);

      assert.deepStrictEqual(read.agent, { id, ...rest });
      assert.strictEqual(read.instructions, String.trim(instructions.replaceAll("\r\n", "\n")));
    }).pipe(Effect.provide(empty)),
);

// Random text rarely holds these.
it.effect.each([
  { what: "Windows line ends", wrote: "Plan trips.\r\nBe kind.", reads: "Plan trips.\nBe kind." },
  {
    what: "a --- line",
    wrote: "Plan trips.\n\n---\n\nBe kind.",
    reads: "Plan trips.\n\n---\n\nBe kind.",
  },
  {
    what: "a long line",
    wrote: "Plan trips for the whole family, and ask before you book anything.",
    reads: "Plan trips for the whole family, and ask before you book anything.",
  },
])("reads back an agent whose instructions hold $what", ({ wrote, reads }) =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;
    const id = AgentId.make("new");

    yield* agents.create(id, { name: "Mia", instructions: wrote });

    assert.strictEqual((yield* agents.get(id)).instructions, reads);
  }).pipe(Effect.provide(empty)),
);

const written = `---
# Who it is.
name: "Mia" # short
model: anthropic/claude-opus-5-5
ticket: 12345678901234567890
face:
  # Like mine.
  skin: tan # in summer
  head: crown
  wings: big
rules:
  WebFetch: ask # always
---
You plan trips.

  - Kindly.
`;

const mia = AgentId.make("mia");

/** Runs `run` on Mia's file, in a workspace of its own. */
const withMia = <A, E>(
  run: (file: string) => Effect.Effect<A, E, Agents.Service | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const file = `${folder}/agents/mia.md`;

    yield* fileSystem.makeDirectory(`${folder}/agents`);
    yield* fileSystem.writeFileString(file, written);

    return yield* run(file).pipe(Effect.provide(WorkspaceAgents.layer({ folder })));
  }).pipe(Effect.provide(BunServices.layer));

it.effect.each([
  {
    text: "Hi.",
    why: "it must start with a line ---, then a line name: with the agent's name, then another line ---",
  },
  {
    text: "---\nname: [unclosed\n---\n",
    why: "YAML stops making sense at its line 2: look there, above it and just below for a tab, a wrong indent, or a missing quote, bracket or space after a colon",
  },
  {
    text: "---\nname: Mia\nname: Al\n---\n",
    why: "its line 3 has the same name as a line above it, or a pointer that could be the same",
  },
  {
    text: "---\nname: Mia\nface: &f\n  a: *f\n---\n",
    why: "one of its pointers, such as *name, leads to nothing goodbots can read there",
  },
  {
    text: "---\nname: 123\n---\n",
    why: "it needs a line name: with the agent's name, as text with no space at either end",
  },
  {
    text: "---\nname: Mia\nmodel: 4\n---\n",
    why: "its model must be provider/model, or a list of them, with no space at either end",
  },
  { text: "---\nname: Mia\nsteps: 0\n---\n", why: "its steps must be a whole number, 1 or more" },
  {
    text: "---\nname: Mia\nrules: ask\n---\n",
    why: "its rules must be one `Tool: rule` line per tool",
  },
  {
    text: "---\nname: Mia\nrules:\n  Forget: secret\n---\n",
    why: "its rule for Forget must be allow, ask-after-outside, ask or never",
  },
  {
    text: "---\nname: Mia\nrules:\n  webfetch: never\n---\n",
    why: "its line webfetch must be named WebFetch",
  },
  {
    text: "---\nname: Mia\nrules:\n  Default: never\n---\n",
    why: "its line Default must be named default",
  },
])("says what is wrong with a broken file, until it is fixed: $why", ({ text, why }) =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { broken } = yield* Agents.Service;

      yield* fileSystem.writeFileString(file, text);
      const before = yield* broken;

      yield* fileSystem.writeFileString(file, written);
      const after = yield* broken;

      assert.deepStrictEqual(before, [{ file: "agents/mia.md", why }]);
      assert.deepStrictEqual(after, []);
    }),
  ),
);

it.effect("goes on following the broken files while their folder can't be read", () =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const { followBroken } = yield* Agents.Service;
      const folder = file.replace("/mia.md", "");

      yield* fileSystem.chmod(folder, 0o000);

      const first = yield* Effect.ensuring(
        Stream.runHead(followBroken),
        Effect.orDie(fileSystem.chmod(folder, 0o700)),
      );

      assert.deepStrictEqual(first, Option.some([]));
    }),
  ),
);

it.effect.each([
  {
    what: "name",
    change: (draft: AgentDraft) => ({ ...draft, name: "Mía: travel" }),
    now: written.replace('"Mia"', '"Mía: travel"'),
  },
  {
    what: "instructions",
    change: (draft: AgentDraft) => ({ ...draft, instructions: "Be brief." }),
    now: written.replace(/You plan[^]*$/, "\nBe brief.\n"),
  },
  {
    what: "face",
    change: ({ name, instructions }: AgentDraft) => ({
      name,
      instructions,
      face: { kind: "alien", skin: "lime", tee: "red", background: "blue" } as const,
    }),
    now: written
      .replace("skin: tan", "skin: lime")
      .replace("wings: big\n", "wings: big\n  kind: alien\n  tee: red\n  background: blue\n"),
  },
])("an edit to the $what keeps the other fields and the comments", ({ change, now }) =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;
      const { agent, instructions, digest } = yield* agents.open(mia);
      const { name, face } = agent;

      yield* fileSystem.chmod(file, 0o600);
      yield* agents.edit(mia, change({ name, ...(face && { face }), instructions }), digest);

      assert.strictEqual(yield* fileSystem.readFileString(file), now);
      assert.strictEqual((yield* fileSystem.stat(file)).mode & 0o777, 0o600);
    }),
  ),
);

it.effect("refuses an edit to a file that changed since it was opened, and leaves it", () =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;
      const { digest } = yield* agents.open(mia);

      yield* fileSystem.writeFileString(file, `${written}Be late.\n`);

      const refused = yield* Effect.flip(
        agents.edit(mia, { name: "Mia", instructions: "Be brief." }, digest),
      );

      assert.strictEqual(refused._tag, "AgentChanged");
      assert.strictEqual(yield* fileSystem.readFileString(file), `${written}Be late.\n`);
    }),
  ),
);

it.effect("a new name keeps a face goodbots can't draw", () =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;

      yield* fileSystem.writeFileString(file, "---\nname: Mia\nface: mia.png # mine\n---\nHi.\n");

      const { digest } = yield* agents.open(mia);

      yield* agents.edit(mia, { name: "Al", instructions: "Hi." }, digest);

      assert.strictEqual(
        yield* fileSystem.readFileString(file),
        "---\nname: Al\nface: mia.png # mine\n---\nHi.\n",
      );
    }),
  ),
);

it.effect.each([
  { why: "another field points to its name", held: "---\nname: &n Mia\ntitle: *n\n---\nHi.\n" },
  { why: "it isn't UTF-8", held: "---\nname: Mia\n---\nCaf\u00e9.\n" },
])("refuses an edit that would lose part of a file, when $why", ({ held }) =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;
      const bytes = Uint8Array.from(held, (character) => character.charCodeAt(0));

      yield* fileSystem.writeFile(file, bytes);

      const { digest, instructions } = yield* agents.open(mia);
      const refused = yield* Effect.flip(agents.edit(mia, { name: "Al", instructions }, digest));

      assert.strictEqual(refused._tag, "SaveRefused");
      assert.deepStrictEqual(yield* fileSystem.readFile(file), bytes);
    }),
  ),
);

const front = "---\nname: Mia # me\nsteps: 3\n";

it.effect.each([
  {
    what: "changes a tool's line",
    held: `${front}rules:\n  # Careful.\n  Forget: ask # always\n  default: ask\n---\n\nHi.\n`,
    to: "never",
    now: `${front}rules:\n  # Careful.\n  Forget: never # always\n  default: ask\n---\n\nHi.\n`,
  },
  {
    what: "adds one after the others",
    held: `${front}rules:\n  default: ask\n---\nHi.\n`,
    to: "allow",
    now: `${front}rules:\n  default: ask\n  Forget: allow\n---\nHi.\n`,
  },
  {
    what: "adds the first",
    held: `${front}---\nHi.\n`,
    to: "ask",
    now: `${front}rules:\n  Forget: ask\n---\nHi.\n`,
  },
  {
    what: "takes one out",
    held: `${front}rules:\n  Forget: ask\n  default: ask\n---\nHi.\n`,
    to: undefined,
    now: `${front}rules:\n  default: ask\n---\nHi.\n`,
  },
  {
    what: "that isn't there takes no other out",
    held: `${front}rules:\n  default: ask\n---\nHi.\n`,
    to: undefined,
    now: `${front}rules:\n  default: ask\n---\nHi.\n`,
  },
  {
    what: "takes the last one out",
    held: `${front}rules:\n  Forget: ask\n---\nHi.\n`,
    to: undefined,
    now: `${front}---\nHi.\n`,
  },
] as const)("a rule $what, and the rest of the file stays", ({ held, to, now }) =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;

      yield* fileSystem.writeFileString(file, held);

      const { digest } = yield* agents.open(mia);

      yield* agents.setRule(mia, { tool: "Forget", to }, digest);

      assert.strictEqual(yield* fileSystem.readFileString(file), now);
    }),
  ),
);

it.effect("refuses a rule that would change another tool's too, and leaves the file", () =>
  withMia((file) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const agents = yield* Agents.Service;

      const held = "---\nname: Mia\nrules:\n  Forget: &r ask\n  Remember: *r\n---\nHi.\n";

      yield* fileSystem.writeFileString(file, held);

      const { digest } = yield* agents.open(mia);

      const refused = yield* Effect.flip(
        agents.setRule(mia, { tool: "Forget", to: "allow" }, digest),
      );

      assert.strictEqual(refused._tag, "SaveRefused");
      assert.strictEqual(yield* fileSystem.readFileString(file), held);
    }),
  ),
);

it.effect.each([
  { header: "Rules:\n  Forget: never" },
  { header: "rule:" },
  { header: "rules:\nForget: never" },
  { header: "rules:\n  linear_*: never" },
  { header: "agent:\n  rules:\n    Forget: never" },
  { header: "tools:\n  - Forget: Never" },
  { header: "tools: &all\n  - *all" },
  { header: "face:\n  rules:\n    Forget: never" },
])(
  "skips a file with a rule outside its rules block, one for unclear tools, or a block with no end: $header",
  ({ header }) =>
    withMia((file) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const agents = yield* Agents.Service;

        yield* fileSystem.writeFileString(file, `---\nname: Mia\n${header}\n---\nHi.\n`);

        assert.deepStrictEqual(yield* agents.list, []);
      }),
    ),
);
