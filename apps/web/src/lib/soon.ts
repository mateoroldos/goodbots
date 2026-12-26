/** How long an answer may take before it is slow, in milliseconds. */
export const moment = 400;

/** What `reading` gives, or nothing when that is slow or fails: a page then opens without it, and says so there. */
export const soon = <Value>(reading: Promise<Value>) =>
  Promise.race([
    reading.catch(() => undefined),
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), moment);
    }),
  ]);
