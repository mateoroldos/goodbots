import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Settings } from "@goodbots/core/settings";
import { Array, Effect, FileSystem, Logger, String } from "effect";
import { WorkspaceSettings } from "./settings.ts";

/** A workspace folder whose `goodbots.yaml` holds `text`, with tools of your own. */
const folderWith = Effect.fnUntraced(function* (text: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = yield* fileSystem.makeTempDirectoryScoped();

  yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, text);
  yield* fileSystem.makeDirectory(`${folder}/tools`);
  yield* fileSystem.writeFileString(`${folder}/tools/create-invoice.ts`, "");
  yield* fileSystem.writeFileString(`${folder}/tools/forget.ts`, "");
  yield* fileSystem.writeFileString(`${folder}/tools/Default.ts`, "");
  yield* fileSystem.writeFileString(`${folder}/tools/package.json`, "{}");

  return folder;
});

/** The settings of `folder` as they apply. */
const settingsOf = (folder: string) =>
  Settings.Service.use((settings) => settings.current).pipe(
    Effect.provide(WorkspaceSettings.layer({ folder })),
  );

const usual = ["anthropic/claude-opus-5-5"];

it.layer(BunServices.layer)("goodbots.yaml", (it) => {
  it.effect.each([
    { case: "only a comment", text: "# Settings\n", model: usual, warnings: [] },
    { case: "nothing", text: "", model: usual, warnings: [[undefined, undefined]] },
    {
      case: "one model",
      text: "version: 1\nmodel: openrouter/moonshotai/kimi-k2\n",
      model: ["openrouter/moonshotai/kimi-k2"],
      warnings: [],
    },
    {
      case: "several models",
      text: "model:\n  - openai/gpt-x\n  - anthropic/claude-x\n",
      model: ["openai/gpt-x", "anthropic/claude-x"],
      warnings: [],
    },
    {
      case: "a model that isn't a name",
      text: "version: 1\n\nmodel: 5\n",
      model: usual,
      warnings: [["model", 3]],
    },
    {
      case: "a model without its provider",
      text: "model: gpt-x\n",
      model: usual,
      warnings: [["model", 1]],
    },
    {
      case: "a setting goodbots doesn't know, beside one it does",
      text: "modle: openai/gpt-x\nmodel: openai/gpt-y\n",
      model: ["openai/gpt-y"],
      warnings: [["modle", 1]],
    },
    {
      case: "a setting written twice as its first",
      text: "model: openai/gpt-x\nversion: 1\nmodel: openai/gpt-y\n",
      model: ["openai/gpt-x"],
      warnings: [["model", 3]],
    },
    {
      case: "a later format, with settings of its own",
      text: "version: 2\nmodel: openai/gpt-x\nvoice: loud\n",
      model: ["openai/gpt-x"],
      warnings: [["version", 1]],
    },
    {
      case: "a version that isn't a number",
      text: "version: one\n",
      model: usual,
      warnings: [["version", 1]],
    },
    {
      case: "text that isn't YAML",
      text: "model: openai/gpt-x\nrules: [\n",
      model: usual,
      warnings: [[undefined, 3]],
    },
    {
      case: "a value that points nowhere",
      text: "version: 1\nmodel: *nope\n",
      model: usual,
      warnings: [["model", 2]],
    },
    { case: "a list", text: "- model\n", model: usual, warnings: [[undefined, undefined]] },
    {
      case: "a file too large for History",
      text: `model: openai/gpt-x\n#${String.repeat(1024 * 1024)("a")}\n`,
      model: usual,
      warnings: [[undefined, undefined]],
    },
  ])("reads $case, and warns about what it can't use", ({ text, model, warnings }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual([...settings.model], model);
      assert.deepStrictEqual(
        settings.warnings.map(({ field, line }) => [field, line]),
        warnings,
      );
    }),
  );

  it.effect.each([
    ["version: 1\n", true],
    ["model: openai/gpt-x\n", false],
    // It still holds the place of one you would add.
    ["model: 4\n", false],
    ["rules: [\n", false],
  ] as const)("%j has room for a model line: %s", ([text, isModelOpen]) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.strictEqual(settings.isModelOpen, isModelOpen);
    }),
  );

  it.effect.each([
    { case: "nothing as unset", text: "version: 1\n", titleModel: undefined, warned: false },
    { case: "off", text: "titleModel: off\n", titleModel: "off", warned: false },
    {
      case: "one model as a list of it",
      text: "titleModel: anthropic/claude-haiku-5-5\n",
      titleModel: ["anthropic/claude-haiku-5-5"],
      warned: false,
    },
    {
      case: "a list of models",
      text: "titleModel:\n  - openai/gpt-x\n  - openai/gpt-y\n",
      titleModel: ["openai/gpt-x", "openai/gpt-y"],
      warned: false,
    },
    {
      case: "a name that is no model as unset",
      text: "titleModel: fast\n",
      titleModel: undefined,
      warned: true,
    },
  ])("reads the model that names threads: $case", ({ text, titleModel, warned }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual(
        [settings.titleModel, settings.warnings.map(({ field }) => field)],
        [titleModel, warned ? ["titleModel"] : []],
      );
    }),
  );

  it.effect.each([
    { case: "off", text: "transcribe: off\n", transcribe: "off", warned: false },
    {
      case: "one model as a list of it",
      text: "transcribe: openai/whisper-1\n",
      transcribe: ["openai/whisper-1"],
      warned: false,
    },
    {
      case: "a name that is no model as unset",
      text: "transcribe: whisper\n",
      transcribe: undefined,
      warned: true,
    },
  ])("reads who writes out recordings: $case", ({ text, transcribe, warned }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual(
        [settings.transcribe, settings.warnings.map(({ field }) => field)],
        [transcribe, warned ? ["transcribe"] : []],
      );
    }),
  );

  it.effect.each([
    { case: "nothing as unset", text: "version: 1\n", zone: undefined, warned: false },
    { case: "a zone", text: "timezone: Europe/Madrid\n", zone: "Europe/Madrid", warned: false },
    { case: "no zone's name as unset", text: "timezone: Madrid\n", zone: undefined, warned: true },
  ])("reads the zone of new schedules: $case", ({ text, zone, warned }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual(
        [settings.timezone?.id, settings.warnings.map(({ field }) => field)],
        [zone, warned ? ["timezone"] : []],
      );
    }),
  );

  it.effect.each([
    {
      case: "a rule per tool",
      text: "rules:\n  WebFetch: never\n  Remember: allow\n",
      rules: { WebFetch: "never", Remember: "allow" },
      warnings: [],
    },
    {
      case: "a rule for a tool of your own, and one whose name no tool has",
      text: "rules:\n  create-invoice: ask\n  create-invoce: never\n  package.json: ask\n",
      rules: { "create-invoice": "ask", "create-invoce": "never", "package.json": "ask" },
      warnings: [
        ["rules.create-invoce", 3],
        ["rules.package.json", 4],
      ],
    },
    {
      case: "a rule for a tool of yours that has the name of goodbots' own in another case",
      text: "rules:\n  forget: never\n  Forget: allow\n",
      rules: { forget: "never", Forget: "allow" },
      warnings: [],
    },
    {
      case: "a rule it can't read as one that asks",
      text: "rules:\n  # Not this one.\n  WebFetch: nver\n  Remember: allow\n  Forget:\n",
      rules: { WebFetch: "ask", Remember: "allow", Forget: "ask" },
      warnings: [
        ["rules.WebFetch", 3],
        ["rules.Forget", 5],
      ],
    },
    {
      case: "a rule for all of a connection's tools it can't read, which may have been never, as unreadable",
      text: "rules:\n  linear__*: nevr\nconnections:\n  linear: https://mcp.linear.app/mcp\n",
      rules: "unreadable",
      warnings: [["rules.linear__*", 2]],
    },
    {
      case: "rules that aren't lines as unreadable",
      text: "rules: never\n",
      rules: "unreadable",
      warnings: [["rules", 1]],
    },
    {
      case: "rules that point at another block as unreadable",
      text: "base: &usual\n  WebFetch: never\nrules: *usual\n",
      rules: "unreadable",
      warnings: [
        ["base", 1],
        ["rules", 3],
      ],
    },
    {
      case: "a tool with two rules as its strictest",
      text: "rules:\n  WebFetch: never\n  WebFetch: allow\n  Remember: allow\n  Remember: ask\n",
      rules: { WebFetch: "never", Remember: "ask" },
      warnings: [
        ["rules.WebFetch", 2],
        ["rules.WebFetch", 3],
        ["rules.Remember", 4],
        ["rules.Remember", 5],
      ],
    },
    {
      case: "rules as a list as unreadable",
      text: "rules:\n  - WebFetch: never\n",
      rules: "unreadable",
      warnings: [["rules", 1]],
    },
    {
      case: "rules written twice as unreadable",
      text: "rules:\n  Remember: allow\nrules:\n  WebFetch: never\n",
      rules: "unreadable",
      warnings: [["rules", 3]],
    },
    {
      case: "rules with a tool named by a pointer as unreadable",
      text: "name: &tool WebFetch\nrules:\n  *tool : never\n",
      rules: "unreadable",
      warnings: [
        ["name", 1],
        ["rules", 3],
      ],
    },
    {
      case: "rules with a tagged merge as unreadable",
      text: "rules:\n  !!merge <<: { WebFetch: never }\n",
      rules: "unreadable",
      warnings: [["rules.<<", 2]],
    },
    {
      case: "rules that merge another block as unreadable",
      text: "base: &usual\n  WebFetch: never\nrules:\n  <<: *usual\n",
      rules: "unreadable",
      warnings: [
        ["base", 1],
        ["rules.<<", 4],
      ],
    },
    {
      case: "rules under a misspelt name as unreadable",
      text: "Rules:\n  WebFetch: nver\n",
      rules: "unreadable",
      warnings: [["Rules", 1]],
    },
    {
      case: "rules beside a line outside their block as unreadable",
      text: "rules:\n  Remember: allow\nWebFetch: Never\n",
      rules: "unreadable",
      warnings: [["WebFetch", 3]],
    },
    {
      case: "rules under another setting, by a wrong indent, as unreadable",
      text: "titleModel:\n  WebFetch: never\n",
      rules: "unreadable",
      warnings: [["titleModel", 1]],
    },
    {
      case: "a setting set to a word that is also a rule as no rule",
      text: "titleModel: never\n",
      rules: {},
      warnings: [["titleModel", 1]],
    },
    {
      case: "rules nested too deep in their block as unreadable",
      text: "rules:\n  tools:\n    WebFetch: never\n",
      rules: "unreadable",
      warnings: [["rules.tools", 2]],
    },
    {
      case: "a rule where the tool should be as unreadable",
      text: "rules:\n  never: WebFetch\n",
      rules: "unreadable",
      warnings: [["rules.never", 2]],
    },
    {
      case: "tools listed under a rule in another block as unreadable",
      text: "tools:\n  never: [WebFetch]\n",
      rules: "unreadable",
      warnings: [["tools", 1]],
    },
    {
      case: "tools listed under a rule as unreadable",
      text: "never: [WebFetch]\n",
      rules: "unreadable",
      warnings: [["never", 1]],
    },
    {
      case: "a setting whose value can't be read, which may hold a rule, as unreadable",
      text: "tools:\n  WebFetch: never\n  Remember: *gone\n",
      rules: "unreadable",
      warnings: [["tools", 1]],
    },
    {
      case: "a setting that holds itself as unreadable",
      text: "loop: &loop\n  again: *loop\n",
      rules: "unreadable",
      warnings: [["loop", 1]],
    },
    {
      case: "a setting goodbots doesn't know as no rule",
      text: "theme: dark\n",
      rules: {},
      warnings: [["theme", 1]],
    },
    {
      case: "a setting of a later format as no rule",
      text: "version: 2\nupdates: ask\n",
      rules: {},
      warnings: [["version", 1]],
    },
    {
      case: "an empty file's rules as unreadable",
      text: "",
      rules: "unreadable",
      warnings: [[undefined, undefined]],
    },
    {
      case: "the rules of text that isn't YAML as unreadable",
      text: "rules:\n  WebFetch: never\nnote: [unclosed\n",
      rules: "unreadable",
      warnings: [[undefined, 4]],
    },
    {
      case: "the rules of a file too large for History as unreadable",
      text: `rules:\n  WebFetch: never\n#${String.repeat(1024 * 1024)("a")}\n`,
      rules: "unreadable",
      warnings: [[undefined, undefined]],
    },
    {
      case: "a setting named by a pointer as unreadable",
      text: "name: &key titleModel\n*key : off\n",
      rules: "unreadable",
      warnings: [
        ["name", 1],
        [undefined, 2],
      ],
    },
    {
      case: "a rule for a name no tool has, with a warning as it does nothing",
      text: "rules:\n  WebSearch: never\n  SendEmail: never\n",
      rules: { WebSearch: "never", SendEmail: "never" },
      warnings: [["rules.SendEmail", 3]],
    },
    {
      case: "a tool in another case as unreadable, as its rule covers nothing",
      text: "rules:\n  Remember: allow\n  webfetch: never\n",
      rules: "unreadable",
      warnings: [["rules.webfetch", 3]],
    },
    {
      case: "a default in another case as unreadable",
      text: "rules:\n  Default: never\n",
      rules: "unreadable",
      warnings: [["rules.Default", 2]],
    },
    {
      case: "a rule for the tool that reads long results, without a warning",
      text: "rules:\n  ReadResult: ask\n",
      rules: { ReadResult: "ask" },
      warnings: [],
    },
    {
      case: "a rule for a tool a later format may know, without a warning of its own",
      text: "version: 2\nrules:\n  SendEmail: never\n",
      rules: { SendEmail: "never" },
      warnings: [["version", 1]],
    },
    {
      case: "a rule for a name no tool has, in rules it can't read whole, with one warning for them all",
      text: "rules:\n  SendEmail: never\n  <<: ask\n",
      rules: "unreadable",
      warnings: [["rules.<<", 3]],
    },
    {
      case: "a rule for a connection's tools, with a warning when there is no such connection or tool",
      text: "connections:\n  linear: https://mcp.linear.app/mcp\nrules:\n  linear__*: ask\n  linear__create_issue: never\n  lniear__*: ask\n  linear__issues/create: never\n",
      rules: {
        "linear__*": "ask",
        linear__create_issue: "never",
        "lniear__*": "ask",
        "linear__issues/create": "never",
      },
      warnings: [
        ["rules.lniear__*", 6],
        ["rules.linear__issues/create", 7],
      ],
    },
    {
      case: "a rule for a * that stands for no connection as unreadable",
      text: "rules:\n  linear_*: never\n",
      rules: "unreadable",
      warnings: [["rules.linear_*", 2]],
    },
    { case: "no rules yet", text: "rules:\n", rules: {}, warnings: [] },
    {
      case: "a default for the tools without a line",
      text: "rules:\n  default: never\n  Remember: allow\n",
      rules: { default: "never", Remember: "allow" },
      warnings: [],
    },
    {
      case: "the strictest of two defaults, where nothing is stricter than never",
      text: "rules:\n  default: never\n  default: nevr\n",
      rules: { default: "never" },
      warnings: [
        ["rules.default", 2],
        ["rules.default", 3],
      ],
    },
    {
      case: "rules with a default it can read and one it can't as unreadable",
      text: "rules:\n  default: allow\n  default: nevr\n",
      rules: "unreadable",
      warnings: [
        ["rules.default", 2],
        ["rules.default", 3],
      ],
    },
    {
      case: "rules whose default it can't read as unreadable, as it may have been a never",
      text: "rules:\n  default: nevr\n  Remember: allow\n",
      rules: "unreadable",
      warnings: [["rules.default", 2]],
    },
    {
      case: "a rule that asks after outside text as stricter than allow, and looser than ask",
      text: "rules:\n  Remember: ask-after-outside\n  Remember: allow\n  Forget: ask-after-outside\n  Forget: ask\n",
      rules: { Remember: "ask-after-outside", Forget: "ask" },
      warnings: [
        ["rules.Remember", 2],
        ["rules.Remember", 3],
        ["rules.Forget", 4],
        ["rules.Forget", 5],
      ],
    },
  ])("reads $case", ({ text, rules, warnings }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual<unknown>(settings.rules, rules);
      assert.deepStrictEqual(
        settings.warnings.map(({ field, line }) => [field, line]),
        warnings,
      );
    }),
  );

  it.effect.each([
    {
      case: "a misspelt name, and not of a setting that holds none",
      text: "theme: dark\nRules:\n  WebFetch: never\n",
      hiding: [["Rules", 2]],
    },
    {
      case: "each line nested too deep, and not of one that only counts as ask",
      text: "rules:\n  web:\n    WebFetch: never\n  Remember: nver\n  memory:\n    Forget: never\n",
      hiding: [
        ["rules.web", 2],
        ["rules.memory", 5],
      ],
    },
    {
      case: "the default it can't read, and not of the one it can",
      text: "rules:\n  default: allow\n  default: nevr\n",
      hiding: [["rules.default", 3]],
    },
    {
      case: "a second block, whatever is in the first",
      text: "rules:\n  Remember: allow\nrules:\n  WebFetch: never\n",
      hiding: [["rules", 3]],
    },
  ])("says which lines hide the rules: $case", ({ text, hiding }) =>
    Effect.gen(function* () {
      const { warnings } = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual(
        warnings.filter(({ hidesRules }) => hidesRules).map(({ field, line }) => [field, line]),
        hiding,
      );
    }),
  );

  it.effect.each(["foo: *gone\n", "foo: &foo\n  again: *foo\n"])(
    "says that %j may hold a rule, not that it looks like it",
    (text) =>
      Effect.gen(function* () {
        const { warnings } = yield* settingsOf(yield* folderWith(text));

        assert.deepStrictEqual(
          warnings.map(({ message }) => message),
          ["its value can't be read, so it may hold a rule"],
        );
      }),
  );

  it.effect.each(["key: !sk!SECRET x\n", "key: |sk-SECRET\n", 'key: "\\USKSECRET"\n'])(
    "says nothing of what %j holds, only its line",
    (text) =>
      Effect.gen(function* () {
        const { warnings } = yield* settingsOf(yield* folderWith(text));

        assert.deepStrictEqual(
          warnings.map(({ line, message }) => [line, message]),
          [[1, "it isn't YAML, so every setting takes its default"]],
        );
      }),
  );

  it.effect("says what isn't YAML in one line, without quoting the lines around it", () =>
    Effect.gen(function* () {
      const { warnings } = yield* settingsOf(
        yield* folderWith("rules:\n  WebFetch: never\nnote: [unclosed\n"),
      );

      assert.deepStrictEqual(
        warnings.map(({ message }) => message),
        [
          "it isn't YAML, so every setting takes its default: Flow sequence in block collection must be sufficiently indented and end with a ]",
        ],
      );
    }),
  );

  it.effect(
    "reads the file's next edit on the next read, and the defaults once the file is gone",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith("model: openai/gpt-x\n");

        const models = yield* Effect.gen(function* () {
          const settings = yield* Settings.Service;
          const first = yield* settings.current;

          yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "model: openai/gpt-y\n");

          const second = yield* settings.current;

          yield* fileSystem.remove(`${folder}/goodbots.yaml`);

          const gone = yield* settings.current;

          return [
            [...first.model],
            [...second.model],
            [...gone.model],
            gone.warnings.map(({ message }) => message),
          ];
        }).pipe(Effect.provide(WorkspaceSettings.layer({ folder })));

        assert.deepStrictEqual(models, [
          ["openai/gpt-x"],
          ["openai/gpt-y"],
          usual,
          ["it is missing, so every setting takes its default"],
        ]);
      }),
  );

  it.effect(
    "logs a warning at start and once more only when it changes, however often it is read",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith("model: 5\n");
        const logged: Array<unknown> = [];

        const logger = Logger.make(({ message }) => {
          logged.push(message);
        });

        yield* Effect.gen(function* () {
          const settings = yield* Settings.Service;
          const atStart = logged.flat().length;

          yield* settings.current;
          yield* settings.current;
          yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "model: 6\nmodle: x\n");
          yield* settings.current;

          assert.strictEqual(atStart, 1);
        }).pipe(
          Effect.provide(WorkspaceSettings.layer({ folder })),
          Effect.provide(Logger.layer([logger])),
        );

        assert.deepStrictEqual(logged.flat(), [
          "goodbots.yaml line 1, model: it must be provider/model, or a list of them, so the default applies",
          "goodbots.yaml line 1, model: it must be provider/model, or a list of them, so the default applies\ngoodbots.yaml line 2, modle: goodbots doesn't know this setting. If a secret is there, take it out and make a new one. Until this is fixed, goodbots saves no version of the file, as a version is for good.",
        ]);
      }),
  );

  it.effect.each([
    {
      given: "cut short",
      text: "connections:\n  a: { url: https://a.example, token: TOKEN\nmodel: a/b\n",
    },
    { given: "out of place", text: 'connections:\n  a: { token: "x" "TOKEN" }\n' },
  ])("never repeats a token in text that isn't YAML: one $given", ({ text }) =>
    Effect.gen(function* () {
      const token = "sk-placeholder-not-a-key";
      const { warnings } = yield* settingsOf(yield* folderWith(text.replace("TOKEN", token)));

      assert.strictEqual(warnings.length, 1);
      assert.notInclude(warnings.map(({ message }) => message).join("\n"), token);
    }),
  );

  it.effect(
    "keeps its rules whatever words a connection holds, and loses them to a refused line with a rule in it or a name it can't read",
    () =>
      Effect.gen(function* () {
        const rules = "rules: { WebFetch: never }\n";

        const named = yield* settingsOf(
          yield* folderWith(
            `${rules}connections:\n  ask: { command: [run, allow, never] }\n  b: { url: https://b.example, tokn: B_TOKEN }\n`,
          ),
        );

        const indented = yield* settingsOf(
          yield* folderWith(
            "connections:\n  a: https://a.example\n  rules:\n    WebFetch: never\n",
          ),
        );

        const among = yield* settingsOf(
          yield* folderWith(`${rules}connections:\n  SendEmail: never\n`),
        );

        const listed = yield* settingsOf(yield* folderWith("connections:\n  - WebFetch: never\n"));

        const unnamed = yield* settingsOf(yield* folderWith(`${rules}? [a]\n: ask\n`));

        assert.deepStrictEqual(
          Array.map([named, indented, among, listed, unnamed], ({ rules, warnings }) => [
            rules,
            Array.map(warnings, ({ line, hidesRules, mayHoldSecret }) => [
              line,
              hidesRules,
              mayHoldSecret,
            ]),
          ]),
          [
            [{ WebFetch: "never" }, [[4, false, true]]],
            ["unreadable", [[3, true, true]]],
            ["unreadable", [[3, true, true]]],
            ["unreadable", [[1, true, true]]],
            ["unreadable", [[2, true, true]]],
          ],
        );
      }),
  );

  const long = "anthropic/claude-x # Mine.\nrules: { SendEmail: never }\n";

  it.effect.each([
    ["adds a line", "version: 1\n# None yet.", "version: 1\n# None yet.\nmodel: openai/a:b\n"],
    ["ends lines as the file does", "version: 1\r\n", "version: 1\r\nmodel: openai/a:b\r\n"],
    [
      "puts it in place of another, and keeps the rest",
      `model:   ${long}`,
      `model:   ${long.replace("anthropic/claude-x", "openai/a:b")}`,
    ],
    ["leaves a list to you", "model: [a/b, c/d]\n", undefined],
    ["leaves a file on one line to you", "{ version: 1 }\n", undefined],
    ["leaves a file in two parts to you", "version: 1\n...\n", undefined],
  ] as const)("chooses a model: %s", ([, from, to]) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith(from);

      const isRefused = yield* Settings.Service.use((settings) =>
        settings.chooseModel("openai/a:b"),
      ).pipe(
        Effect.as(false),
        Effect.catchTag("SaveRefused", () => Effect.succeed(true)),
        Effect.provide(WorkspaceSettings.layer({ folder })),
      );

      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/goodbots.yaml`), to ?? from);
      assert.strictEqual(isRefused, to === undefined);
    }),
  );
});
