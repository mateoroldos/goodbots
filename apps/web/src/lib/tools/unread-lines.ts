import type { Warning } from "@goodbots/domain/settings";
import { readable } from "#lib/text/agent-text.ts";

/** Whether `field`, a path in `goodbots.yaml`, is the block of connections or a line of it. */
const isAboutConnections = (field: string) =>
  field === "connections" || field.startsWith("connections.");

/** What goodbots can't use in `goodbots.yaml` that is a connection, or can hide one, as the Tools page shows it. */
export const unreadLines = (warnings: ReadonlyArray<Warning>) =>
  warnings.flatMap(({ field, line, message }) =>
    field === undefined || isAboutConnections(field)
      ? [
          {
            line,
            message: readable(message),
            /** Whether it is a connection's: else goodbots can't tell what is in the file. */
            isConnection: field !== undefined,
          },
        ]
      : [],
  );
