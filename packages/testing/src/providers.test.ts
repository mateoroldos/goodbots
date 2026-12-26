import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Connections } from "@goodbots/core/connections";
import { History } from "@goodbots/core/history";
import { ModelCheck } from "@goodbots/core/model-check";
import { Models } from "@goodbots/core/models";
import { ProviderKeys } from "@goodbots/core/provider-keys";
import { Providers } from "@goodbots/core/providers";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Actor } from "@goodbots/domain/activity";
import { KeyStanding } from "@goodbots/domain/provider";
import { ProviderModels } from "@goodbots/models/provider-models";
import { SavedKeys } from "@goodbots/models/saved-keys";
import { GitWorkspace } from "@goodbots/workspace/workspace";
import {
  Array,
  Config,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Option,
  Predicate,
  Redacted,
} from "effect";
import { LanguageModel } from "effect/ai";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { FetchHttpClient } from "effect/http";
import { noConnections } from "./fixtures.ts";

const you = Actor.cases.You.make({});

/** A chat completion that says hello, as OpenAI and OpenRouter stream it. */
const hello = () =>
  new Response(
    [
      { delta: { role: "assistant", content: "Hello" }, finish_reason: null },
      { delta: {}, finish_reason: "stop" },
    ]
      .map((choice) =>
        JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          created: 1,
          model: "a",
          choices: [{ index: 0, ...choice }],
          ...(choice.finish_reason === "stop" && {
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
        }),
      )
      .map((chunk) => `data: ${chunk}\n\n`)
      .join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );

/** Whom a request asks, with which key and for which model. */
interface Asked {
  readonly host: string;
  readonly key: string;
  readonly body: string;
}

/** goodbots on a workspace whose settings are `written`, and providers that answer as `answer` says. */
const goodbots = Effect.fnUntraced(function* (
  written: string,
  answer: (asked: Asked) => Response | Promise<Response> = hello,
  environment: Record<string, string> = {},
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = yield* fileSystem.makeTempDirectoryScoped();
  const secrets = `${folder}/secrets`;
  const settings = `${folder}/workspace/goodbots.yaml`;
  const asked: Array<Asked> = [];

  yield* fileSystem.makeDirectory(`${folder}/workspace`);
  yield* fileSystem.writeFileString(settings, written);

  const fetch: typeof globalThis.fetch = Object.assign(
    async (...[url, init]: Parameters<typeof globalThis.fetch>) => {
      const request = new Request(url.toString(), init);

      const one = {
        host: new URL(request.url).host,
        key: request.headers.get("authorization") ?? request.headers.get("x-api-key") ?? "",
        body: await request.text(),
      };

      asked.push(one);

      return answer(one);
    },
    { preconnect: globalThis.fetch.preconnect },
  );

  const layer = Providers.layer.pipe(
    Layer.provideMerge(Layer.merge(ModelCheck.layer, History.layer)),
    Layer.provideMerge(
      Layer.mergeAll(
        SqliteDatabase.layer({ filename: ":memory:" }),
        GitWorkspace.layer({ folder: `${folder}/workspace` }),
        ProviderModels.layer,
        Layer.succeed(Connections.Service, noConnections),
        layerWebCrypto,
      ),
    ),
    Layer.provideMerge(
      Layer.merge(
        ConfigProvider.layerAdd(ConfigProvider.fromDir({ rootPath: secrets })),
        SavedKeys.layerConfig({ secrets: Config.succeed(secrets) }),
      ),
    ),
    Layer.provide([
      Layer.succeed(FetchHttpClient.Fetch, fetch),
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ PATH: process.env["PATH"], ...environment }),
      ),
    ]),
  );

  return {
    asked,
    layer,
    file: settings,
    settings: Effect.orDie(fileSystem.readFileString(settings)),
  };
});

const did = Effect.flatMap(ActivityLog.Service, (log) =>
  Effect.map(log.latest(10), (entries) => Array.map(entries, ({ action }) => action._tag)),
);

const connect = (provider: "openai" | "openrouter", key: string) =>
  Providers.Service.use((providers) => providers.connect(provider, Redacted.make(key), you));

it.layer(BunServices.layer)("providers", (it) => {
  it.effect("keeps nothing of a key whose provider doesn't answer, and never repeats the key", () =>
    Effect.gen(function* () {
      const { layer, settings } = yield* goodbots("version: 1\n", ({ key }) =>
        Response.json({ error: { message: `No credit on ${key}`, code: 402 } }, { status: 402 }),
      );

      yield* Effect.gen(function* () {
        const failed = yield* Effect.flip(connect("openrouter", "sk-or-placeholder"));

        assert.strictEqual(failed._tag, "Providers.NotAnswered");
        assert.notInclude(JSON.stringify(failed), "sk-or-placeholder");
        assert.deepStrictEqual(
          yield* ProviderKeys.Service.use((keys) => keys.standing("openrouter")),
          KeyStanding.cases.Missing.make({}),
        );
        assert.deepStrictEqual(yield* did, []);
      }).pipe(Effect.provide(layer));

      assert.strictEqual(yield* settings, "version: 1\n");
    }),
  );

  it.effect(
    "has your agents think with the first one that answers, and with another once told",
    () =>
      Effect.gen(function* () {
        const { asked, layer, settings } = yield* goodbots("version: 1\n");

        yield* Effect.gen(function* () {
          const providers = yield* Providers.Service;
          const first = yield* connect("openrouter", "sk-or-placeholder");

          assert.isTrue(first.isChosen);
          assert.strictEqual(yield* settings, `version: 1\nmodel: ${first.model}\n`);

          const second = yield* connect("openai", "sk-placeholder");

          assert.isFalse(second.isChosen);
          assert.strictEqual(yield* settings, `version: 1\nmodel: ${first.model}\n`);

          yield* providers.choose("openai", you);

          assert.strictEqual(yield* settings, `version: 1\nmodel: ${second.model}\n`);
          assert.deepStrictEqual(yield* did, [
            "ModelChosen",
            "ModelKeySaved",
            "ModelChosen",
            "ModelKeySaved",
          ]);
        }).pipe(Effect.provide(layer));

        assert.deepStrictEqual(
          Array.map(asked, ({ host, key }) => [host, key]),
          [
            ["openrouter.ai", "Bearer sk-or-placeholder"],
            ["api.openai.com", "Bearer sk-placeholder"],
            ["api.openai.com", "Bearer sk-placeholder"],
          ],
        );
      }),
  );

  it.effect(
    "asks with the key you paste, not the saved one, and leaves the models you listed",
    () =>
      Effect.gen(function* () {
        const listed = "model: [openai/a, openrouter/b/c]\n";
        const { asked, layer, settings } = yield* goodbots(listed);

        yield* Effect.gen(function* () {
          yield* connect("openrouter", "sk-or-older");
          yield* connect("openrouter", "sk-or-newer");

          const last = yield* ModelCheck.Service.use((check) => check.last);

          assert.isTrue(Option.exists(last, Predicate.isTagged("Answered")));
        }).pipe(Effect.provide(layer));

        assert.strictEqual(yield* settings, listed);
        assert.deepStrictEqual(
          Array.map(asked, ({ key }) => key),
          ["Bearer sk-or-older", "Bearer sk-or-newer"],
        );
        assert.include(asked[0]?.body, '"b/c"');
      }),
  );

  it.effect("asks nobody while the environment holds that provider's key", () =>
    Effect.gen(function* () {
      const { asked, layer } = yield* goodbots("version: 1\n", hello, {
        OPENAI_API_KEY: "sk-placeholder-set",
      });

      const refused = yield* Effect.flip(connect("openai", "sk-placeholder")).pipe(
        Effect.provide(layer),
      );

      assert.strictEqual(refused._tag, "KeyInEnvironment");
      assert.deepStrictEqual(asked, []);
    }),
  );

  it.effect(
    "takes the place of a model whose key is refused, asked since goodbots started or not",
    () =>
      Effect.gen(function* () {
        const { layer } = yield* goodbots(
          "version: 1\n",
          ({ host }) =>
            host === "api.anthropic.com" ? Response.json({}, { status: 401 }) : hello(),
          { ANTHROPIC_API_KEY: "sk-ant-placeholder" },
        );

        const { isChosen } = yield* Effect.provide(connect("openai", "sk-placeholder"), layer);

        assert.isTrue(isChosen);
      }),
  );

  it.effect("keeps a model you name while the provider answers", () =>
    Effect.gen(function* () {
      const yours = "version: 1\nmodel: anthropic/mine\n";
      let file = "";

      const { layer, settings, ...rest } = yield* goodbots("version: 1\n", async () => {
        await Bun.write(file, yours);

        return hello();
      });

      ({ file } = rest);

      const { isChosen } = yield* Effect.provide(connect("openai", "sk-placeholder"), layer);

      assert.isFalse(isChosen);
      assert.strictEqual(yield* settings, yours);
    }),
  );

  it.effect("stops using a key once you delete it, while a turn still holds a client with it", () =>
    Effect.gen(function* () {
      const { asked, layer } = yield* goodbots("version: 1\n");

      yield* Effect.gen(function* () {
        const models = yield* Models.Service;
        const providers = yield* Providers.Service;
        const { model } = yield* connect("openai", "sk-placeholder");

        const ask = LanguageModel.generateText({ prompt: "Hi" }).pipe(
          Effect.provide(models.chain([model])[0]),
          Effect.ignore,
        );

        yield* Layer.build(models.chain([model])[0]);
        yield* ask;
        yield* providers.removeKey("openai", you);
        yield* ask;

        assert.strictEqual((yield* did)[0], "ModelKeyRemoved");
      }).pipe(Effect.provide(layer));

      assert.deepStrictEqual(
        Array.map(asked, ({ key }) => key),
        ["Bearer sk-placeholder", "Bearer sk-placeholder", ""],
      );
    }),
  );
});
