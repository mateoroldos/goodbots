interface Provider {
  /** Absent where any server can answer, so the model says who. */
  readonly name?: string;
  /** The environment variable that holds its key; absent for one you sign in to. */
  readonly key?: string;
  /** What setting it up takes, after "Use". */
  readonly takes: string;
}

const signIn = {
  takes: "a ChatGPT plan",
  command: "bun run login:chatgpt",
  then: "It gives you a code to enter at OpenAI, on any device, then says “Signed in.”",
};

const providers: ReadonlyMap<string, Provider> = new Map([
  ["anthropic", { name: "Anthropic", key: "ANTHROPIC_API_KEY", takes: "an Anthropic key" }],
  ["chatgpt", { name: "ChatGPT", takes: signIn.takes }],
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
  /** What you do once it runs. */
  readonly then: string;
}

/** Saves what you paste as the key `name`, for goodbots alone to read: a key in the command would stay in the shell's history. */
const saving = (name: string) =>
  `sh -c 'umask 077; mkdir -p data/secrets; rm -f data/secrets/${name}; cat > data/secrets/${name}'`;

/** The way to set `model` up; none for a provider goodbots doesn't know. */
const wayOf = (model: string): ReadonlyArray<Way> => {
  const provider = providerOf(model);

  if (provider === undefined) {
    return [];
  }

  const { key, takes } = provider;

  return [
    key === undefined
      ? signIn
      : {
          takes,
          command: saving(key),
          then: `Paste the key there, never in this page, then press Enter and Ctrl D. goodbots uses it at once, unless it was started with another ${key}.`,
        },
  ];
};

/** Signing in alone leaves agents on the default model, so this names ChatGPT's in `goodbots.yaml` too. */
const switchToChatGpt: Way = {
  ...signIn,
  command: `${signIn.command} && printf '\\nmodel: chatgpt/gpt-6-luna\\n' >> data/workspace/goodbots.yaml`,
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
