import { ProjectNotFound } from "@goodbots/domain/project";
import type { ProjectId } from "@goodbots/domain/project";
import { eq } from "drizzle-orm";
import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun";
import { Array, Effect, Record } from "effect";
import { project } from "./schema.ts";

/** SQLite says "absent" with null; domain schemas say it with a missing key. Decode the result. */
export const withoutNulls = <Row extends Record<string, unknown>>(row: Row) =>
  Record.filter(row, (value) => value !== null);

/** Fails with `ProjectNotFound` unless the project exists: for a write that names one. */
export const requireProject = Effect.fnUntraced(function* (
  database: EffectSQLiteBunDatabase,
  projectId: ProjectId,
) {
  const found = yield* database
    .select({ id: project.id })
    .from(project)
    .where(eq(project.id, projectId))
    .pipe(Effect.orDie);

  if (!Array.isReadonlyArrayNonEmpty(found)) {
    return yield* new ProjectNotFound({ projectId });
  }
});
