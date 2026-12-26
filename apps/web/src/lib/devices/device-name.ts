import { Array, Option } from "effect";

/** What a browser's `User-Agent` says of it, the first that fits: most also name the ones they come from. */
const browsers = [
  [/\bEdg(?:A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(?:Firefox|FxiOS)\//, "Firefox"],
  [/(?:Chrome|CriOS)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
] as const;

const systems = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bWindows\b/, "Windows"],
  // An iPad says it is one of these.
  [/\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
] as const;

const firstIn = (kinds: ReadonlyArray<readonly [RegExp, string]>, userAgent: string) =>
  Option.map(
    Array.findFirst(kinds, ([pattern]) => pattern.test(userAgent)),
    ([, name]) => name,
  );

/** What to call the browser that sends `userAgent`: "Safari on iPhone". */
export const deviceName = (userAgent: string) => {
  const browser = Option.getOrElse(firstIn(browsers, userAgent), () => "A browser");

  return Option.match(firstIn(systems, userAgent), {
    onNone: () => browser,
    onSome: (system) => `${browser} on ${system}`,
  });
};
