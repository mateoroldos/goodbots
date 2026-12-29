import { assert, it } from "@effect/vitest";
import { ThreadId } from "@goodbots/domain/thread";
import { AiError } from "effect/ai";
import { Failures } from "./failures.ts";

const threadId = ThreadId.fromUuid("0193b2c4-5d6e-7f80-9a1b-000000000001");

it.each([
  [
    "a request refused without a reason",
    new AiError.InvalidRequestError({ description: "Bad request" }),
    true,
  ],
  [
    "a server that fails on the picture",
    new AiError.InternalProviderError({
      description: "Image input is not supported - hint: if this is unexpected, provide the mmproj",
    }),
    true,
  ],
  [
    "an outage of a model named for its pictures",
    new AiError.InternalProviderError({ description: "llama-vision and gpt-image are overloaded" }),
    false,
  ],
  [
    "a prompt that is too long",
    new AiError.InvalidRequestError({ description: "Prompt is too long" }),
    false,
  ],
])("tells whether a model may have refused the pictures: %s", (_, reason, expected) => {
  assert.strictEqual(Failures.mayNotSee(new Failures.TurnFailed({ threadId, reason })), expected);
});
