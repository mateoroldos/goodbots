/** How far your decision on an approval is. */
export type Progress =
  | { readonly kind: "deciding" }
  | { readonly kind: "decided"; readonly decision: "approved" | "denied" }
  | { readonly kind: "failed"; readonly message: string };

/**
 * Whether you can decide an approval, or your decision is on its way: then whatever the list says, as it can hear of
 * the decision before you do.
 */
export const canDecide = (progress: Progress | undefined, isWaiting: boolean) =>
  progress?.kind === "deciding" || (progress?.kind !== "decided" && isWaiting);

/** Why your decision failed. One made since, or one whose answer got lost, leaves nothing to try again. */
export const failureOf = (progress: Progress | undefined, isWaiting: boolean) => {
  if (progress?.kind !== "failed") {
    return undefined;
  }

  return isWaiting ? progress.message : "This is already decided.";
};
