import { decide } from "#lib/approvals/approvals.remote.ts";
import type { Progress } from "#lib/approvals/standing.ts";
import { standingOf } from "#lib/approvals/standing.ts";
import { attempt } from "#lib/attempt.ts";

/** What you decided on one screen, and how far each decision is. */
export class Decisions {
  #progress = $state.raw<Readonly<Record<string, Progress>>>({});

  /** Where an approval stands, given whether it still waits. */
  standing(approvalId: string, isWaiting: boolean) {
    return standingOf(this.#progress[approvalId], isWaiting);
  }

  /** Sends your decision, and says whether it was taken. */
  async decide(approvalId: string, decision: "approved" | "denied") {
    this.#set(approvalId, { kind: "deciding", decision });

    const failure = await attempt(() => decide({ approvalId, decision }), "Decide again");

    this.#set(
      approvalId,
      failure === undefined ? { kind: "decided", decision } : { kind: "failed", message: failure },
    );

    return failure === undefined;
  }

  #set(approvalId: string, progress: Progress) {
    this.#progress = { ...this.#progress, [approvalId]: progress };
  }
}
