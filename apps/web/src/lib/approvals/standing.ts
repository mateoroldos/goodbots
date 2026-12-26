/** How far your own decision on an approval is. */
export type Progress =
  | { readonly kind: "deciding"; readonly decision: "approved" | "denied" }
  | { readonly kind: "decided"; readonly decision: "approved" | "denied" }
  | { readonly kind: "failed"; readonly message: string };

/** Where an approval stands, from your decision and from what waits. */
export type Standing =
  /** You can decide it. `failure` says why your last decision didn't go through. */
  | { readonly kind: "open"; readonly failure: string | undefined }
  /** On its way, or `undefined` when only its card is about to go. */
  | { readonly kind: "deciding"; readonly decision: "approved" | "denied" | undefined }
  | { readonly kind: "decided"; readonly decision: "approved" | "denied" }
  /** Decided, but not by the decision you made here, if you made one. */
  | { readonly kind: "gone"; readonly hasFailed: boolean };

/** Your decision counts before what waits, which can hear of it before you do. */
export const standingOf = (progress: Progress | undefined, isWaiting: boolean): Standing => {
  if (progress?.kind === "deciding" || progress?.kind === "decided") {
    return progress;
  }

  return isWaiting
    ? { kind: "open", failure: progress?.message }
    : { kind: "gone", hasFailed: progress !== undefined };
};

/** Whether it still asks for your decision, or waits for its answer. */
export const isUndecided = ({ kind }: Standing) => kind === "open" || kind === "deciding";

/** Why your decision failed. One made since, or one whose answer got lost, leaves nothing to try again. */
export const failureOf = (standing: Standing) => {
  if (standing.kind === "open") {
    return standing.failure;
  }

  return standing.kind === "gone" && standing.hasFailed ? "This is already decided." : undefined;
};

/**
 * What sets a place in a list: what stands above it, oldest first, and the failures that says. It changes when the
 * place moves, so a press meant for what stood there before decides nothing.
 */
export const placeUnder = (
  above: ReadonlyArray<{ readonly id: string; readonly standing: Standing }>,
) => above.map(({ id, standing }) => (failureOf(standing) === undefined ? id : `${id}!`)).join();
