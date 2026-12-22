/** When the day it is `now` began, in your time zone. */
export const midnight = (now: number) => {
  const day = new Date(now);

  day.setHours(0, 0, 0, 0);

  return day.toISOString();
};

/** The entries by the day they happened on, in your time zone, as it is `now`. */
export const byDay = <Entry extends { readonly at: string }>(
  lines: ReadonlyArray<Entry>,
  now: number,
) => {
  const today = new Date(now);
  const yesterday = new Date(now);

  yesterday.setDate(today.getDate() - 1);

  const nameOf = (day: Date) => {
    if (day.toDateString() === today.toDateString()) {
      return "Today";
    }

    if (day.toDateString() === yesterday.toDateString()) {
      return "Yesterday";
    }

    return day.toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(day.getFullYear() !== today.getFullYear() && { year: "numeric" }),
    });
  };

  return [...Map.groupBy(lines, ({ at }) => nameOf(new Date(at)))];
};
