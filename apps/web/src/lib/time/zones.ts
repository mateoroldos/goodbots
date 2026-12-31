/** The cities Chrome still gives by an earlier name. */
const renamed = new Map([
  ["Asia/Calcutta", "Kolkata"],
  ["Asia/Katmandu", "Kathmandu"],
  ["Asia/Rangoon", "Yangon"],
  ["Asia/Saigon", "Ho Chi Minh"],
  ["Europe/Kiev", "Kyiv"],
  ["America/Godthab", "Nuuk"],
]);

/** What you call a zone: its city, as "Buenos Aires" for `America/Argentina/Buenos_Aires`. */
export const cityOf = (zone: string) =>
  renamed.get(zone) ?? (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");

/** The one name this browser has for a zone, which can have two: `Asia/Kolkata` is `Asia/Calcutta` in Chrome. */
const nameHere = (zone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone }).resolvedOptions().timeZone;

/** Whether two names are of one zone. */
export const isSameZone = (one: string, other: string) => nameHere(one) === nameHere(other);

/** How far `zone` is from UTC at `now`: "UTC-3". */
export const offsetOf = (zone: string, now: number) =>
  (
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(now)
      .find(({ type }) => type === "timeZoneName")?.value ?? ""
  ).replace("GMT", "UTC");

/** What a clock in `zone` shows at `now`: "18:30". */
export const timeIn = (zone: string, now: number) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);

/** The zones to choose from: `yours`, the one you are in, then the others by city. `text` is what you find one by. */
export const zonesFrom = (yours: string | undefined, here: string) => {
  const first = yours === undefined || isSameZone(yours, here) ? [yours ?? here] : [yours, here];
  const known = new Set(first.map(nameHere));

  const others = [...Intl.supportedValuesOf("timeZone"), "UTC"]
    .filter((zone) => !known.has(nameHere(zone)))
    .toSorted((one, other) => cityOf(one).localeCompare(cityOf(other)));

  return [...first, ...new Set(others)].map((zone) => ({
    zone,
    text: `${cityOf(zone)} ${zone}`,
  }));
};
