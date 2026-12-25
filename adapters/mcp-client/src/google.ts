const on = (name: string) => `https://www.googleapis.com/auth/${name}`;

/** What Google's guides have an agent ask for, by the host of its server. */
const named: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
  // https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server
  [
    "gmailmcp.googleapis.com",
    [on("gmail.readonly"), on("gmail.compose"), on("gmail.modify"), on("gmail.settings.basic")],
  ],
  // https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server
  [
    "calendarmcp.googleapis.com",
    [
      on("calendar.calendarlist.readonly"),
      on("calendar.events.freebusy"),
      on("calendar.events.readonly"),
      on("calendar.events"),
    ],
  ],
]);

/**
 * What goodbots asks for at `host`, where the service itself wants `listed`. Google's servers list every permission
 * there is, deleting your whole mailbox included, so there only what Google's guides name counts.
 */
export const scopesAt = (host: string, listed: ReadonlyArray<string>) => named.get(host) ?? listed;

/** What Google wants beside the standard to give a sign-in that lasts, also when you signed in before. */
export const paramsFor = (issuer: string) =>
  issuer === "https://accounts.google.com" ? { access_type: "offline", prompt: "consent" } : {};

export * as Google from "./google.ts";
