import { BunFileSystem, BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { ChatGpt } from "../src/lib/server/chatgpt.ts";

ChatGpt.login.pipe(
  Effect.provide([BunFileSystem.layer, FetchHttpClient.layer]),
  BunRuntime.runMain,
);
