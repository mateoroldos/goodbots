import { assert, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { Incidents } from "./incidents.ts";
import { OriginGuard } from "./origin-guard.ts";

const routes = Layer.mergeAll(
  HttpRouter.add("POST", "/ok", HttpServerResponse.empty({ status: 204 })),
  HttpRouter.add("GET", "/broken", Effect.die("The database file is gone")),
);

const app = Layer.mergeAll(
  routes,
  OriginGuard.layer({ origins: ["http://127.0.0.1:4321"] }),
  Incidents.layer.pipe(Layer.provide(layerWebCrypto)),
);

/** Sends one request through the app and answers its response. */
const call = (path: string, init: RequestInit) =>
  Effect.acquireUseRelease(
    Effect.sync(() => HttpRouter.toWebHandler(app, { disableLogger: true })),
    ({ handler }) =>
      Effect.promise(() => handler(new Request(`http://127.0.0.1:4321${path}`, init))),
    ({ dispose }) => Effect.promise(dispose),
  );

it.effect("serves only this server's Host, and only its own Origin when a browser sends one", () =>
  Effect.gen(function* () {
    const statuses = yield* Effect.forEach(
      [
        { host: "127.0.0.1:4321", origin: "http://127.0.0.1:4321" },
        { host: "127.0.0.1:4321" },
        { host: "127.0.0.1:4321", origin: "https://evil.example" },
        { host: "evil.example", origin: "http://evil.example" },
      ],
      (headers) => Effect.map(call("/ok", { method: "POST", headers }), ({ status }) => status),
    );

    assert.deepStrictEqual(statuses, [204, 204, 403, 403]);
  }),
);

it.effect("answers a defect with 500 and an incident id", () =>
  Effect.gen(function* () {
    const response = yield* call("/broken", { headers: { host: "127.0.0.1:4321" } });

    assert.strictEqual(response.status, 500);
    assert.match(response.headers.get("x-incident-id") ?? "", /^inc_[0-9a-f-]{36}$/);
  }),
);
