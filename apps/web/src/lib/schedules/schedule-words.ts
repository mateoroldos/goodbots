import type { Every, Monthly, Once, Rhythm, Weekday, Weekly } from "@goodbots/domain/schedule";
import type { Outcome } from "#lib/schedules/run-outcome.ts";

const names: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

/** The week as people read it, from Monday. */
const week = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const satisfies ReadonlyArray<Weekday>;

const listed = new Intl.ListFormat("en-GB", { type: "conjunction" });

const daysOf = (days: ReadonlyArray<Weekday>) => {
  const on = week.filter((day) => days.includes(day));
  const free = week.filter((day) => !days.includes(day));

  if (free.length === 0) {
    return "Every day";
  }

  if (free.join() === "saturday,sunday") {
    return "Weekdays";
  }

  return on.length === 1
    ? `Every ${listed.format(on.map((day) => names[day]))}`
    : listed.format(on.map((day) => names[day]));
};

/** The most times a list's words name one by one. More are counted, as every hour would be 24. */
const mostNamed = 4;

const timesOn = (days: string, times: Weekly["times"], most: number) => {
  const at = [...new Set(times)].toSorted();

  return at.length > most
    ? `${days}, ${at.length} times from ${at[0]} to ${at.at(-1)}`
    : `${days} at ${listed.format(at)}`;
};

const ordinals = new Intl.PluralRules("en-GB", { type: "ordinal" });
const endings = { one: "st", two: "nd", few: "rd", other: "th", zero: "th", many: "th" };

/** Says what a month without one of the days does, as February has no 30th. */
const monthDaysOf = (monthDays: Monthly["monthDays"]) => {
  const on = [...new Set(monthDays)].toSorted((one, other) => one - other);

  if (on.join() === "31") {
    return "On the last day of every month";
  }

  const said = listed.format(on.map((day) => `${day}${endings[ordinals.select(day)]}`));

  return `Every month on the ${said}${on.some((day) => day > 28) ? " or its last day," : ""}`;
};

const onceWords = ({ date, time }: Once) => {
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" });

  return `Once, on ${day.format(new Date(date)).replace(",", "")} at ${time}`;
};

const minutesPerDay = 1440;

/** With how many runs a day it makes, as each one costs. */
const everyWords = ({ everyMinutes: minutes }: Every) => {
  const [count, unit] = minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  const said = count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`;
  const runs = Math.round(minutesPerDay / minutes);

  return runs > 1
    ? `${said}, ${minutesPerDay % minutes === 0 ? "" : "about "}${runs} runs a day`
    : said;
};

/**
 * A rhythm in words: "Weekdays at 07:00", "Once, on Monday 1 June 2026 at 07:00", "Every hour, 24 runs a day". Past
 * `most` times a day, it counts them.
 */
export const rhythmWords = (when: Rhythm, most = mostNamed) => {
  if ("date" in when) {
    return onceWords(when);
  }

  if ("everyMinutes" in when) {
    return everyWords(when);
  }

  return timesOn(
    "monthDays" in when ? monthDaysOf(when.monthDays) : daysOf(when.days),
    when.times,
    most,
  );
};

/** `rhythm` by the clocks of `zone`. */
export const inZone = (rhythm: string, zone: string) => `${rhythm}, ${zone} time`;

/** When a schedule runs, by the clocks of its own zone, if it goes by any, which is named where yours is another. */
export const rhythmHere = ({
  rhythm,
  zone,
}: {
  readonly rhythm: string;
  readonly zone: string | undefined;
}) =>
  zone === undefined || zone === new Intl.DateTimeFormat().resolvedOptions().timeZone
    ? rhythm
    : inZone(rhythm, zone);

/** The day `at` is on in your time zone, as `2026-06-01`. */
const dayOf = (at: number) => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(at);

const yearOf = (at: number) => new Intl.DateTimeFormat("en-GB", { year: "numeric" }).format(at);

/** How many days on your calendar from `now` to `at`. */
const daysTo = (at: number, now: number) =>
  Math.round((Date.parse(dayOf(at)) - Date.parse(dayOf(now))) / 86_400_000);

/**
 * A date in your time zone, whatever the schedule's: "tomorrow at 07:00". Past a week away it has its date, with the
 * year when that is another.
 */
export const dateWords = (iso: string, now: number) => {
  const at = Date.parse(iso);
  const days = daysTo(at, now);

  const said = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", options).format(at);

  const time = said({ hour: "2-digit", minute: "2-digit" });

  if (days === 0) {
    return `today at ${time}`;
  }

  if (days === 1) {
    return `tomorrow at ${time}`;
  }

  if (days === -1) {
    return `yesterday at ${time}`;
  }

  return days > 1 && days < 7
    ? `${said({ weekday: "long" })} at ${time}`
    : `${said({
        day: "numeric",
        month: "long",
        ...(yearOf(at) !== yearOf(now) && { year: "numeric" }),
      })} at ${time}`;
};

/** With a capital, to start a line. */
export const starting = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What a list of schedules says first: how many need you, else how many are coming up. */
export const schedulesHeadline = ({
  coming,
  paused,
  ended,
}: Record<
  "coming" | "paused" | "ended",
  ReadonlyArray<{ readonly last: Pick<Outcome, "kind"> | undefined }>
>) => {
  const needing = [...coming, ...paused, ...ended].filter(({ last }) => last?.kind === "you");

  if (needing.length > 0) {
    return needing.length === 1 ? "One schedule needs you" : `${needing.length} schedules need you`;
  }

  if (coming.length === 0) {
    return "Nothing is coming up";
  }

  return coming.length === 1
    ? "One schedule is coming up"
    : `${coming.length} schedules are coming up`;
};
