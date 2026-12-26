const thisMachine = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Whether a browser anywhere but on the machine goodbots runs on would look for `hostname` on its own. */
export const isThisMachine = (hostname: string) => thisMachine.has(hostname);

/**
 * Where a service sends your browser back to when you open goodbots at `url`. It takes only https or this machine, so
 * for a goodbots you open over plain http elsewhere it is an address on this machine that won't open, and you paste it.
 */
export const returnAddress = ({
  protocol,
  hostname,
  port,
  origin,
}: Pick<URL, "protocol" | "hostname" | "port" | "origin">) => {
  const isTaken = protocol === "https:" || isThisMachine(hostname);

  return `${isTaken ? origin : `http://127.0.0.1:${port || "80"}`}/connections/callback`;
};
