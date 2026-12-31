/** What you call a zone: its city, as "Buenos Aires" for `America/Argentina/Buenos_Aires`. */
export const cityOf = (zone: string) => (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");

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
  const first = [...new Set([yours ?? here, here])];

  const others = [...Intl.supportedValuesOf("timeZone"), "UTC"]
    .filter((zone) => !first.includes(zone))
    .toSorted((one, other) => cityOf(one).localeCompare(cityOf(other)));

  return [...first, ...new Set(others)].map((zone) => ({
    zone,
    text: `${cityOf(zone)} ${zone}`,
  }));
};
