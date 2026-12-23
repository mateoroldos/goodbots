interface Provider {
  /** Absent where any server can answer, so the model says who. */
  readonly name?: string;
  /** The environment variable that holds its key; absent for one you sign in to. */
  readonly key?: string;
  /** What setting it up takes, after "Use". */
  readonly takes: string;
}

const providers: ReadonlyMap<string, Provider> = new Map([
  ["anthropic", { name: "Anthropic", key: "ANTHROPIC_API_KEY", takes: "an Anthropic key" }],
  ["chatgpt", { name: "ChatGPT", takes: "a ChatGPT sign-in" }],
  ["openrouter", { name: "OpenRouter", key: "OPENROUTER_API_KEY", takes: "an OpenRouter key" }],
  ["openai", { key: "OPENAI_API_KEY", takes: "an OpenAI key" }],
]);

const providerOf = (model: string) => providers.get(model.split("/")[0] ?? "");

/** Who answers as `model`: its provider, or the model itself. */
export const answering = (model: string) => providerOf(model)?.name ?? model;

/** One way to set a model up, for the shell in goodbots' folder. */
export interface Way {
  readonly takes: string;
  readonly command: string;
  /** Whether goodbots must stop first: it reads keys only as it starts. */
  readonly restarts: boolean;
}

const signIn = "bun run login:chatgpt";

/** The way to set `model` up; none for a provider goodbots doesn't know. */
const wayOf = (model: string): ReadonlyArray<Way> => {
  const provider = providerOf(model);

  if (provider === undefined) {
    return [];
  }

  const { key, takes } = provider;

  return [
    key === undefined
      ? { takes, command: signIn, restarts: false }
      : { takes, command: `${key}=your-key bun run dev`, restarts: true },
  ];
};

/** Signing in alone leaves agents on the default model, so this names ChatGPT's in `goodbots.yaml` too. */
const switchToChatGpt: Way = {
  takes: "a ChatGPT sign-in",
  command: `${signIn} && printf '\\nmodel: chatgpt/gpt-6-luna\\n' >> data/workspace/goodbots.yaml`,
  restarts: false,
};

/**
 * The ways to set up the model agents think with, the one to try first at the front. While `isOpen`, no one chose
 * `model`, so ChatGPT is one too: the first, unless `model` has its key already.
 */
export const waysFor = (
  model: string,
  { isOpen, isSetUp }: { readonly isOpen: boolean; readonly isSetUp: boolean },
): ReadonlyArray<Way> => {
  const own = wayOf(model);

  if (!isOpen) {
    return own;
  }

  return isSetUp ? [...own, switchToChatGpt] : [switchToChatGpt, ...own];
};
