import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Cause, Effect, Exit, Layer } from "effect";
import { SqliteDatabase } from "./database.ts";

const first = "20261214152313_init";

/** A folder with a database only the first migration ran on, which holds one project. */
const behind = Effect.gen(function* () {
  const folder = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "goodbots-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true })),
  );

  const filename = join(folder, "goodbots.sqlite");
  const init = join(import.meta.dirname, "../drizzle", first, "migration.sql");
  const statements = yield* Effect.promise(() => readFile(init, "utf8"));

  const raw = new Database(filename);

  raw.run(statements);
  raw.run(
    "CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric, name text, applied_at TEXT)",
  );
  raw.run("INSERT INTO __drizzle_migrations (hash, created_at, name) VALUES ('', 0, ?)", [first]);
  raw.run("INSERT INTO project (id, title, status, created_at) VALUES ('prj_1', 'Rio', '', '')");
  raw.close();

  return {
    filename,
    backups: join(folder, "backups"),
    open: Effect.scoped(Layer.build(SqliteDatabase.layer({ filename }))),
  };
});

/** The projects' titles and how many migrations ran. */
const held = (filename: string) => {
  const raw = new Database(filename, { readonly: true });

  const titles = raw.query("SELECT title FROM project").values().flat();
  const migrations = raw.query("SELECT name FROM __drizzle_migrations").values().length;

  raw.close();

  return { titles, migrations };
};

it.effect("copies a database that is behind before it changes, once, for you alone to read", () =>
  Effect.gen(function* () {
    const { filename, backups, open } = yield* behind;

    yield* open;
    yield* open;

    const copy = join(backups, `${first}.sqlite`);
    const { mode } = yield* Effect.promise(() => stat(copy));

    assert.deepStrictEqual(yield* Effect.promise(() => readdir(backups)), [`${first}.sqlite`]);
    assert.strictEqual(mode & 0o777, 0o600);
    assert.deepStrictEqual(held(copy), { titles: ["Rio"], migrations: 1 });
    assert.deepStrictEqual(held(filename).titles, ["Rio"]);
    assert.isAbove(held(filename).migrations, 1);
  }),
);

it.effect("makes no copy of a database that is empty or up to date", () =>
  Effect.gen(function* () {
    const { filename, backups, open } = yield* behind;

    yield* Effect.promise(() => rm(filename));
    yield* open;
    yield* open;

    assert.isTrue(Exit.isFailure(yield* Effect.exit(Effect.tryPromise(() => stat(backups)))));
  }),
);

it.effect("keeps the last three copies, and every file that isn't one", () =>
  Effect.gen(function* () {
    const { backups, open } = yield* behind;
    const older = ["1", "2", "3"].map((day) => `2025010${day}000000_older.sqlite`);

    yield* Effect.promise(() => mkdir(backups));

    yield* Effect.forEach([...older, "mine.sqlite"], (name) =>
      Effect.promise(() => writeFile(join(backups, name), "")),
    );

    yield* open;

    assert.sameMembers(yield* Effect.promise(() => readdir(backups)), [
      "20250102000000_older.sqlite",
      "20250103000000_older.sqlite",
      `${first}.sqlite`,
      "mine.sqlite",
    ]);
  }),
);

it.effect("doesn't start when it can't make the copy, and leaves the database as it was", () =>
  Effect.gen(function* () {
    const { filename, backups, open } = yield* behind;

    yield* Effect.promise(() => writeFile(backups, "a file where the folder goes"));

    const stopped = yield* Effect.flip(Effect.sandbox(open));
    const error = Cause.squash(stopped);

    assert.instanceOf(error, Error);
    assert.include(String(error.cause), "EEXIST");
    assert.deepStrictEqual(held(filename), { titles: ["Rio"], migrations: 1 });
  }),
);
