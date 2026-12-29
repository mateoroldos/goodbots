import type { FileRefused } from "@goodbots/domain/file";
import { readable } from "#lib/text/agent-text.ts";

const whys: Readonly<Record<FileRefused["why"], string>> = {
  empty: "it’s empty.",
  big: "it’s too large. A file can have 20 MB, and a picture 100 megapixels. Add a smaller copy.",
  heavy: "it takes too long to read. Add a simpler copy.",
  broken: "it’s damaged. Open it on your device and save it again.",
  format: "goodbots can’t open this kind of picture. Save it as a JPEG and add that.",
  unknown: "goodbots reads JPEG, PNG, WebP and GIF pictures.",
};

/** Why goodbots didn't take a file, and what to do about it. */
export const whyNotAdded = (name: string, why: FileRefused["why"]) =>
  `${readable(name)} wasn’t added: ${whys[why]}`;
