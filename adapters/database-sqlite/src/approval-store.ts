import { ApprovalStore } from "@goodbots/core/approval-store";
import type { ActivityId, Attribution } from "@goodbots/domain/activity";
import { approvalDecided, approvalRequested } from "@goodbots/domain/activity";
import type { ApprovalId, Decision } from "@goodbots/domain/approval";
import {
  Approval,
  ApprovalConflict,
  approvalDatedWhenDecided,
  ApprovalNotFound,
  CallIdTaken,
  Requester,
  ToolCall,
} from "@goodbots/domain/approval";
import { AllGiven } from "@goodbots/domain/given";
import { Origins } from "@goodbots/domain/origin";
import type { ProjectId } from "@goodbots/domain/project";
import { RuledBy } from "@goodbots/domain/rule";
import { Thread } from "@goodbots/domain/thread";
import { Turn } from "@goodbots/domain/turn";
import { and, asc, desc, eq, exists, gt, gte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { Array, Data, DateTime, Effect, Equal, Layer, Schema, Struct } from "effect";
import { SqliteActivityLog } from "./activity-log.ts";
import { Drizzle } from "./drizzle.ts";
import { requireProject, withoutNulls } from "./rows.ts";
import { approval as table, turn } from "./schema.ts";

/** An approval row: the domain value, checked as one, with its requester, call, what ruled it and what its thread had read and been given as JSON text. */
const Row = Schema.Struct({
  ...Approval.fields,
  requester: Schema.fromJsonString(Requester),
  call: Schema.fromJsonString(ToolCall),
  ruledBy: Schema.optionalKey(Schema.fromJsonString(RuledBy)),
  read: Schema.optionalKey(Schema.fromJsonString(Origins)),
  given: Schema.optionalKey(Schema.fromJsonString(AllGiven)),
}).check(approvalDatedWhenDecided);

const toRow = Schema.encodeEffect(Row);

const fromRow = Schema.decodeUnknownEffect(Row);

/** The columns of an approval that `Summary` has, and those of the turn that asked, if goodbots runs its agent. */
const SummaryRow = Schema.Struct({
  ...Struct.pick(Row.fields, ["id", "ruledBy", "status", "decidedAt"]),
  tool: Schema.String,
  turn: Schema.optionalKey(
    Schema.Struct({
      ...Struct.pick(Turn.fields, ["id", "status", "updatedAt"]),
      agentId: Thread.fields.agentId,
    }),
  ),
  wentOn: Schema.Boolean,
});

const summaryFromRow = Schema.decodeUnknownEffect(SummaryRow);

/** Its requester used this call id already: the write rolls back, and the first approval answers. */
class AskedAlready extends Data.TaggedError("AskedAlready")<{ readonly callId: string }> {}

/** Someone decided it first: the write rolls back, and the approval as decided answers. */
class DecidedAlready extends Data.TaggedError("DecidedAlready") {}

export const layer = Layer.effect(
  ApprovalStore.Service,
  Effect.gen(function* () {
    const database = yield* Drizzle.Service;
    const { write } = yield* SqliteActivityLog.Writer;

    const find = (approvalId: ApprovalId) =>
      database
        .select()
        .from(table)
        .where(eq(table.id, approvalId))
        .pipe(
          Effect.flatMap(Effect.forEach((row) => fromRow(withoutNulls(row)))),
          Effect.orDie,
          Effect.map(Array.head),
        );

    const request = Effect.fn("ApprovalStore.request")(function* (
      value: Approval,
      activityId: ActivityId,
    ) {
      const row = { ...(yield* toRow(value).pipe(Effect.orDie)), callId: value.call.callId };
      const { projectId } = value;

      // The insert itself finds a call asked for already, so two requests at once still store one approval.
      return yield* write(
        approvalRequested(value, activityId),
        Effect.gen(function* () {
          if (projectId !== undefined) {
            yield* requireProject(database, projectId);
          }

          const inserted = yield* database
            .insert(table)
            .values(row)
            .onConflictDoNothing({ target: [table.requester, table.callId] })
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          // Only a call id conflicts: SQLite keeps rows whose call_id is null apart.
          if (!Array.isReadonlyArrayNonEmpty(inserted) && row.callId !== undefined) {
            return yield* new AskedAlready({ callId: row.callId });
          }

          return value;
        }),
      ).pipe(
        Effect.catchTag("AskedAlready", ({ callId }) =>
          Effect.gen(function* () {
            const rows = yield* database
              .select()
              .from(table)
              .where(and(eq(table.requester, row.requester), eq(table.callId, callId)))
              .pipe(Effect.orDie);

            const first = yield* fromRow(
              withoutNulls(yield* Effect.orDie(Effect.fromOption(Array.head(rows)))),
            ).pipe(Effect.orDie);

            // The call id names one call: an approval for it never answers another.
            if (!Equal.equals(first.call, value.call)) {
              return yield* new CallIdTaken({ callId, approvalId: first.id });
            }

            return first;
          }),
        ),
      );
    });

    const get = (approvalId: ApprovalId) =>
      find(approvalId).pipe(
        Effect.flatMap(Effect.fromOption),
        Effect.catchTag("NoSuchElementError", () => new ApprovalNotFound({ approvalId })),
        Effect.withSpan("ApprovalStore.get"),
      );

    const decide = Effect.fn("ApprovalStore.decide")(function* (
      approvalId: ApprovalId,
      decision: Decision,
      by: Attribution,
    ) {
      const at = yield* DateTime.now;

      /** Answers an approval decided already: as it is when it went this way, else a conflict. */
      const settled = (current: Approval) =>
        current.status === decision || current.status === "pending"
          ? Effect.succeed(current)
          : Effect.fail(new ApprovalConflict({ approvalId, status: current.status, decision }));

      const current = yield* get(approvalId);

      if (current.status !== "pending") {
        return yield* settled(current);
      }

      const changed = Approval.make({ ...current, status: decision, decidedAt: at });

      // The update finds a decision made since the read, so two decisions at once still store one.
      return yield* write(
        approvalDecided(changed, decision, at, by),
        Effect.gen(function* () {
          const updated = yield* database
            .update(table)
            .set({ status: decision, decidedAt: DateTime.formatIso(at) })
            .where(and(eq(table.id, approvalId), eq(table.status, "pending")))
            .returning({ id: table.id })
            .pipe(Effect.orDie);

          if (!Array.isReadonlyArrayNonEmpty(updated)) {
            return yield* new DecidedAlready();
          }

          return changed;
        }),
      ).pipe(Effect.catchTag("DecidedAlready", () => Effect.flatMap(get(approvalId), settled)));
    });

    const pending = Effect.gen(function* () {
      const rows = yield* database
        .select()
        .from(table)
        .where(eq(table.status, "pending"))
        .orderBy(asc(table.createdAt), asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }).pipe(Effect.orDie, Effect.withSpan("ApprovalStore.pending"));

    const later = alias(turn, "later");

    /** Whether a later turn of the same thread ended by itself. */
    const wentOn = exists(
      database
        .select({ id: later.id })
        .from(later)
        .where(
          and(eq(later.threadId, turn.threadId), gt(later.id, turn.id), eq(later.status, "done")),
        ),
    );

    const pendingOrDecidedSince = Effect.fn("ApprovalStore.pendingOrDecidedSince")(function* (
      projectId: ProjectId,
      since: DateTime.Utc,
    ) {
      // An agent goodbots doesn't run has none. What you haven't decided has no date, so it comes last.
      const isInTurn = eq(turn.id, sql`json_extract(${table.requester}, '$.turnId')`);

      const rows = yield* database
        .select({
          id: table.id,
          tool: sql<string>`json_extract(${table.call}, '$.name')`,
          ruledBy: table.ruledBy,
          status: table.status,
          decidedAt: table.decidedAt,
          turn: {
            id: turn.id,
            status: turn.status,
            updatedAt: turn.updatedAt,
            agentId: sql<string>`json_extract(${table.requester}, '$.agentId')`,
          },
          wentOn: wentOn.mapWith(Boolean),
        })
        .from(table)
        .leftJoin(turn, isInTurn)
        .where(
          and(
            eq(table.projectId, projectId),
            or(eq(table.status, "pending"), gte(table.decidedAt, DateTime.formatIso(since))),
          ),
        )
        .orderBy(desc(table.decidedAt), asc(table.createdAt))
        .limit(500);

      return yield* Effect.forEach(rows, (row) => summaryFromRow(withoutNulls(row)));
    }, Effect.orDie);

    const encodeRequester = Schema.encodeEffect(Schema.fromJsonString(Requester));

    const requestedBy = Effect.fn("ApprovalStore.requestedBy")(function* (requester: Requester) {
      const rows = yield* database
        .select()
        .from(table)
        .where(eq(table.requester, yield* encodeRequester(requester)))
        .orderBy(asc(table.createdAt), asc(table.id));

      return yield* Effect.forEach(rows, (row) => fromRow(withoutNulls(row)));
    }, Effect.orDie);

    return ApprovalStore.Service.of({
      request,
      decide,
      get,
      pending,
      pendingOrDecidedSince,
      requestedBy,
    });
  }),
);

export * as SqliteApprovalStore from "./approval-store.ts";
