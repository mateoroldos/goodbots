import type { Decision } from "@goodbots/domain/approval";

/** What you decided, wherever it shows: a row, a thread, the activity and a channel. */
export const decisionWords: Readonly<Record<Decision, string>> = {
  approved: "Approved",
  denied: "Declined",
};
