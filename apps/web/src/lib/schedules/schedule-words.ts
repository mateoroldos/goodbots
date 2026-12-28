import type { Every, Once, Rhythm, Weekday, Weekly } from "@goodbots/domain/schedule";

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

/** More than four times are counted, as every hour would be 24. */
const weeklyWords = ({ days, times }: Weekly) => {
  const at = [...new Set(times)].toSorted();

  return at.length > 4
    ? `${daysOf(days)}, ${at.length} times from ${at[0]} to ${at.at(-1)}`
    : `${daysOf(days)} at ${listed.format(at)}`;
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

/** A rhythm in words: "Weekdays at 07:00", "Once, on Monday 1 June 2026 at 07:00", "Every hour, 24 runs a day". */
export const rhythmWords = (when: Rhythm) => {
  if ("date" in when) {
    return onceWords(when);
  }

  return "everyMinutes" in when ? everyWords(when) : weeklyWords(when);
};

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
    : `${rhythm}, ${zone} time`;

/** The day `at` is on in your time zone, as `2026-06-01`. */
const dayOf = (at: number) => new Intl.DateTimeFormat("en-CA", { dateStyle: "short" }).format(at);

/** How many days on your calendar from `now` to `at`. */
const daysTo = (at: number, now: number) =>
  Math.round((Date.parse(dayOf(at)) - Date.parse(dayOf(now))) / 86_400_000);

/** A date in your time zone, whatever the schedule's: "tomorrow at 07:00". Past a week away it has its date. */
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
    : `${said({ day: "numeric", month: "long" })} at ${time}`;
};

/** With a capital, to start a line. */
export const starting = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
