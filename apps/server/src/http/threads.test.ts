import { assert, layer } from "@effect/vitest";
import { Projects } from "@goodbots/core/projects";
import { Threads } from "@goodbots/core/threads";
import { SqliteDatabase } from "@goodbots/database-sqlite/database";
import { Api } from "@goodbots/domain/api";
import { textOf } from "@goodbots/domain/message";
import { ThreadId, ThreadNotFound } from "@goodbots/domain/thread";
import { Array, Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { HttpServer } from "effect/http";
import { HttpApiTest } from "effect/http-api";
import { randal, randalOnly } from "@goodbots/testing/fixtures";
import { ScriptedModel } from "@goodbots/testing/scripted-model";
import { ThreadsHttp } from "./threads.ts";

const core = Layer.mergeAll(Threads.layer, Projects.layer).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      SqliteDatabase.layer({ filename: ":memory:" }),
      randalOnly,
      ScriptedModel.layer([Effect.succeed("Booked."), Effect.succeed("  ")]),
    ),
  ),
  Layer.provide(layerWebCrypto),
);

const client = HttpApiTest.groups(Api, ["threads"]);

const missing = ThreadId.make("thr_0193b2c4-5d6e-7f80-9a1b-000000000009");

layer(Layer.mergeAll(ThreadsHttp.layer.pipe(Layer.provideMerge(core)), HttpServer.layerServices), {
  buildPerTest: true,
})("threads over HTTP", (it) => {
  it.effect("answers a turn with both stored messages, then 503 when the agent replies blank", () =>
    Effect.gen(function* () {
      const api = yield* client;

      const thread = yield* api.threads.start({
        payload: { agentId: randal.id, title: "Flights" },
      });

      const exchange = yield* api.threads.send({
        params: { threadId: thread.id },
        payload: { text: "Is Sofi booked?" },
      });

      const error = yield* Effect.flip(
        api.threads.send({ params: { threadId: thread.id }, payload: { text: "And Juli?" } }),
      );

      const history = yield* api.threads.history({ params: { threadId: thread.id } });

      assert.deepStrictEqual(
        [textOf(exchange.yours), textOf(exchange.reply)],
        ["Is Sofi booked?", "Booked."],
      );
      assert.strictEqual(error._tag, "ServiceUnavailable");
      assert.deepStrictEqual(Array.map(history, textOf), [
        "Is Sofi booked?",
        "Booked.",
        "And Juli?",
      ]);
    }),
  );

  it.effect("answers ThreadNotFound with the id that was missing", () =>
    Effect.gen(function* () {
      const api = yield* client;

      const error = yield* Effect.flip(api.threads.history({ params: { threadId: missing } }));

      assert.deepStrictEqual(error, new ThreadNotFound({ threadId: missing }));
    }),
  );
});
