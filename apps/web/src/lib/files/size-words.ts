const inMegabytes = new Intl.NumberFormat(undefined, {
  style: "unit",
  unit: "megabyte",
  maximumFractionDigits: 1,
});

const inKilobytes = new Intl.NumberFormat(undefined, {
  style: "unit",
  unit: "kilobyte",
  maximumFractionDigits: 0,
});

const megabyte = 1024 * 1024;

/** A file's size as you read it, counted as the 20 MB a file can have are: "1.2 MB", "3 kB". */
export const sizeWords = (bytes: number) =>
  // From here on, kilobytes would say 1,000 or more.
  bytes < 1000 * 1024
    ? inKilobytes.format(Math.max(1, bytes / 1024))
    : inMegabytes.format(bytes / megabyte);
