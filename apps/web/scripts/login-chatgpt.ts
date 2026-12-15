import { BunFileSystem, BunRuntime } from "@effect/platform-bun";
import { Effect } from "effect";
import { FetchHttpClient } from "effect/http";
import { ChatGpt } from "@goodbots/models/chatgpt";

ChatGpt.login.pipe(
  Effect.provide([BunFileSystem.layer, FetchHttpClient.layer]),
  BunRuntime.runMain,
);
