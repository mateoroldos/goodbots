/** Whether what is directly in `tools/` as `name` is a tool, or a file beside them: a test, types, or a hidden one. */
export const isToolFile = ({ name, type }: { readonly name: string; readonly type: string }) =>
  type !== "Directory" && /^[^.].*(?<!\.test|\.d)\.ts$/.test(name);
