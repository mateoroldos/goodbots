/** The files goodbots writes in `tools/` where there are none. Then they are yours: no version holds one until you change it. */
export const starters = {
  // Without it, `bun add` here would install into whichever folder above has one.
  "package.json": `{
  "private": true,
  "type": "module"
}
`,
  "tsconfig.json": `{
  "compilerOptions": {
    "target": "ESNext",
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "module": "Preserve",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  }
}
`,
};
