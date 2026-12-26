import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, it, onTestFinished } from "@effect/vitest";
import { saveCommand, SecretFault, SecretName, secretProblem } from "./secret.ts";
import { agentSentenceOf } from "./tool-problem.ts";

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

it.each(["a file others can read", "a link to one"])(
  "saves over %s as a file of your own",
  (was) => {
    const folder = mkdtempSync(join(tmpdir(), "secret-"));
    const file = join(folder, "STRIPE_KEY");
    const others = join(folder, "others");

    onTestFinished(() => rmSync(folder, { recursive: true }));
    writeFileSync(others, "theirs", { mode: 0o644 });
    (was === "a link to one" ? symlinkSync : copyFileSync)(others, file);
    execFileSync("sh", ["-c", saveCommand(folder, SecretName.make("STRIPE_KEY"))], {
      input: "new",
    });

    assert.strictEqual(readFileSync(file, "utf8"), "new");
    assert.strictEqual(lstatSync(file).mode & 0o777, 0o600);
    assert.strictEqual(readFileSync(others, "utf8"), "theirs");
  },
);

it("tells an agent of no path, whatever is wrong with a secret", () => {
  const told = SecretFault.fields.why.literals.map((why) =>
    agentSentenceOf(secretProblem({ name: SecretName.make("KEY"), why }, "/home/you/secrets")),
  );

  assert.lengthOf(told, 5);
  assert.notInclude(told.join(" "), "/home");
});
