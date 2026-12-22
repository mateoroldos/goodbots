/** How far your decision on an approval is. */
export type Progress =
  | { readonly kind: "deciding" }
  | { readonly kind: "decided"; readonly decision: "approved" | "denied" }
  | { readonly kind: "failed"; readonly message: string };
