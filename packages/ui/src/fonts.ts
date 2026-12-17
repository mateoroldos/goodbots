import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import newsreader from "@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2?url";

/** The faces a first screen draws with, for `<link rel="preload">`: Geist for the interface, Newsreader for headings. */
export const preloadFonts: ReadonlyArray<string> = [geist, newsreader];
