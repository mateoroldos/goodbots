const thisMachine = new Set(["127.0.0.1", "localhost", "[::1]"]);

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
  const isTaken = protocol === "https:" || thisMachine.has(hostname);

  return `${isTaken ? origin : `http://127.0.0.1:${port || "80"}`}/connections/callback`;
};
