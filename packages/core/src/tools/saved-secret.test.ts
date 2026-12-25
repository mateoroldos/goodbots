import { assert, it } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";
import { SavedSecret } from "./saved-secret.ts";

it.effect("gives a tool no key goodbots itself uses, though it is saved", () =>
  Effect.gen(function* () {
    const names = ["GOODBOTS_API_TOKEN", "OPENROUTER_API_KEY", "LINEAR_TOKEN"];

    const saved = ConfigProvider.fromUnknown(
      Object.fromEntries(names.map((name) => [name, "sk-placeholder-not-a-key"])),
    );

    const read = yield* Effect.forEach(names, (name) =>
      SavedSecret.named(name).pipe(
        Effect.match({ onFailure: ({ why }) => why, onSuccess: () => "saved" }),
      ),
    ).pipe(Effect.provide(ConfigProvider.layer(saved)));

    assert.deepStrictEqual(read, ["reserved", "reserved", "saved"]);
  }),
);
