import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, it, onTestFinished } from "@effect/vitest";
import { saveCommand, SecretName } from "./secret.ts";

it("saves what is pasted, for you alone, in a folder of any name", () => {
  const root = mkdtempSync(join(tmpdir(), "secret-"));
  const folder = join(root, String.raw`it's $HOME \\ "mine"`);

  onTestFinished(() => rmSync(root, { recursive: true }));
  execFileSync("sh", ["-c", saveCommand(folder, SecretName.make("STRIPE_KEY"))], {
    input: "sk-placeholder-not-a-key\n",
  });

  const file = join(folder, "STRIPE_KEY");

  assert.strictEqual(readFileSync(file, "utf8"), "sk-placeholder-not-a-key\n");
  assert.strictEqual(statSync(file).mode & 0o777, 0o600);
  assert.strictEqual(statSync(folder).mode & 0o777, 0o700);
});
