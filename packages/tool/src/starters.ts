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
  // It only points to the guide, which goodbots keeps at its own version.
  "AGENTS.md": `# Your tools

Each \`.ts\` file here is a tool that goodbots' agents can call. Read \`node_modules/goodbots/guide.md\` before you write or change one.
`,
};
