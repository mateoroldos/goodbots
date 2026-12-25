const own = import.meta.glob<string>(["./tool.ts", "./runner.ts", "./guide.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** zod's own files, so a tool needs no install and keeps its types: its main entry and what that imports. */
const zod = import.meta.glob<string>(
  [
    "../node_modules/zod/{LICENSE,package.json,index.js,index.d.ts}",
    "../node_modules/zod/v4/{index,classic/*,core/*,locales/*}.{js,d.ts}",
  ],
  { query: "?raw", import: "default", eager: true },
);

/**
 * The files of the package `goodbots`, by path, as a tool file finds them in `node_modules`. Bundled into the code at
 * build time, so the server writes them without this repository beside it.
 */
export const files: ReadonlyMap<string, string> = new Map(
  Object.entries({ ...own, ...zod }).map(([path, content]) => [
    path.replace(/^\.\.?\//, ""),
    content,
  ]),
);
