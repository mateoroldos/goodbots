import type { FileRefused } from "@goodbots/domain/file";
import { readable } from "#lib/text/agent-text.ts";

/** What goodbots can't read, by how its name ends, and what to add instead. The name only helps to say it. */
const unread: ReadonlyArray<readonly [endings: RegExp, said: string]> = [
  [/\.(zip|rar|7z|t?gz|tar)$/i, "goodbots can’t read archives. Unpack it and add what’s inside."],
  [/\.(xlsx?|ods|numbers)$/i, "goodbots can’t read spreadsheets. Save it as a CSV and add that."],
  [/\.(mp4|mov|avi|mkv|webm|m4v)$/i, "goodbots can’t read videos. Add a few pictures of it."],
];

const whys: Readonly<Record<FileRefused["why"], string>> = {
  empty: "it’s empty.",
  big: "it’s too large. A file can have 20 MB, and a picture 100 megapixels. Add a smaller copy.",
  heavy: "it takes too long to read. Add a simpler copy, or only the pages you need.",
  broken: "it’s damaged. Open it on your device and save it again.",
  format: "goodbots can’t open this kind of picture. Save it as a JPEG and add that.",
  locked: "it opens with a password. Save a copy without one and add that.",
  unknown: "goodbots reads pictures, PDFs, and text such as notes, CSV and code.",
};

/** Why goodbots didn't take a file, and what to do about it. */
export const whyNotAdded = (name: string, why: FileRefused["why"]) => {
  const kind = why === "unknown" ? unread.find(([endings]) => endings.test(name)) : undefined;

  return `${readable(name)} wasn’t added: ${kind?.[1] ?? whys[why]}`;
};
