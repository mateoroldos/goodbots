import { McpApprovalTools } from "@goodbots/mcp-server/mcp-approval-tools";
import type { Context } from "effect";
import { McpProjectTools } from "@goodbots/mcp-server/mcp-project-tools";
import { Config, Effect, Layer, Option, Redacted } from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Digest, Mac } from "effect/crypto";
import { version } from "../../../../../package.json";
import type { Core } from "./core.ts";

/** Lets in only a bearer of `GOODBOTS_API_TOKEN`; with none set, no one. */
const Auth = HttpRouter.middleware(
  Effect.gen(function* () {
    const hasher = yield* Digest.Digest;
    const token = yield* Config.option(Config.Redacted("GOODBOTS_API_TOKEN"));

    // Hashed, so the compare takes the same time whatever the lengths.
    const digest = (value: string) => hasher.digest(Digest.sha256, new TextEncoder().encode(value));

    const expected = yield* Effect.transposeOption(
      Option.map(
        Option.filter(token, (value) => Redacted.value(value) !== ""),
        (value) => digest(Redacted.value(value)),
      ),
    );

    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;

        // The scheme is case-insensitive (RFC 9110); a header without it gives no token.
        const bearer = /^bearer +(.+)$/i.exec(request.headers["authorization"] ?? "");
        const given = yield* digest(bearer?.[1] ?? "");

        if (Option.isNone(expected)) {
          return HttpServerResponse.text("Set GOODBOTS_API_TOKEN on the server to let agents in.", {
            status: 401,
          });
        }

        if (!Mac.timingSafeEqual(given, expected.value)) {
          return HttpServerResponse.text(
            "Send goodbots' token as: Authorization: Bearer <token>.",
            {
              status: 401,
            },
          );
        }

        return yield* httpEffect;
      });
  }),
  { global: true },
).pipe(Layer.provide(Digest.layerWebCrypto));

/**
 * goodbots' MCP endpoint at `/mcp`, for agents it doesn't run. Speaks the 2025-11-25 revision most clients use, and
 * 2026-07-28; sessions live in this process. Browsers are refused: they send an Origin, and no origin is allowed.
 */
export const layer = Layer.mergeAll(
  McpServer.layerHttp({
    name: "goodbots",
    version,
    instructions:
      "goodbots is where the user approves what agents do and follows their projects. Before a call that acts outside this machine or can't be undone, ask with request_approval and run it only once approved. When your work moves one of the user's projects forward, say where it stands with set_project_status.",
    path: "/mcp",
    protocols: [McpProtocol.v2025_11_25, McpProtocol.v2026_07_28],
    allowedOrigins: [],
    allowSessionTermination: true,
    registrations: Layer.mergeAll(McpApprovalTools.layer, McpProjectTools.layer),
  }),
  Auth,
);

/** `/mcp`, answered with core's own services, so an approval you decide in the app wakes the agent waiting on it. */
export const handler = (context: Context.Context<Layer.Success<typeof Core.layer>>) =>
  HttpRouter.toWebHandler(layer.pipe(Layer.provide(Layer.succeedContext(context))), {
    disableLogger: true,
  });

export * as Mcp from "./mcp.ts";
