# goodbots

A self-hosted personal agent. Give it a project; it moves it forward and asks you only when it needs to.

You see what is waiting on you, what your agents are doing, and where each project stands. An agent's tools run on their own; a rule you write makes one ask you first, or never run.

## Status

Pre-alpha. It runs on your machine: threads with your agents, projects, and approvals that outside agents such as Claude Code ask for over MCP. What it stores may still change.

Its pages have no login, unlike MCP, which needs `GOODBOTS_API_TOKEN`: anyone who can reach its address can read your threads and approve as you. It listens on `127.0.0.1` only; if you set `GOODBOTS_HTTP_HOST` (and `GOODBOTS_HTTP_ORIGIN` to match) to reach it from elsewhere, put something in front that signs you in.

Why it exists and what it will and won't be: [VISION.md](VISION.md).

## Run it

You need [mise](https://mise.jdx.dev), which installs the bun and node this repository pins, and git 2.28 or later, which keeps your agents' history.

```sh
git clone https://github.com/mateoroldos/goodbots.git
cd goodbots
mise trust && mise run setup   # bun, node and the dependencies
bun run dev:agent              # copies the example agent, Randal, into data/workspace/agents/
ANTHROPIC_API_KEY=sk-ant-... bun run dev
```

`bun` comes from mise: activate mise in your shell, or put `mise exec --` before each `bun` command.

Open <http://localhost:5173>, start a thread with Randal and write to it. Randal thinks with `anthropic/claude-opus-5-5` unless you name another model.

- **Without a key:** `bun run dev:offline` builds goodbots and runs it against a stand-in model on your machine, with its files in a scratch folder. It prints its address and how to stop it. A message `call <Tool> {json}` makes the stand-in call that tool, and a stand-in Telegram takes what you write with `curl`.
- **Your own agent:** create and edit one in the app, or write its file. An agent is a markdown file, `data/workspace/agents/<id>.md`: a `name` in its frontmatter, a `face` if you like, then its instructions. [`workspace.example/agents/randal.md`](workspace.example/agents/randal.md) is one. goodbots reads the file again on each turn.
- **Another model:** set `model:` in `data/workspace/goodbots.yaml`, or in an agent's frontmatter, to `anthropic/<model>`, `openrouter/<model>`, `openai/<model>` or `chatgpt/<model>`. A list is tried in order when a provider fails. For a ChatGPT plan, run `bun run login:chatgpt` first.
- **Thread titles:** a new thread is named by its agent's model, from your first message: one more small request per thread, to the same provider. Set `titleModel:` in `goodbots.yaml` to a cheaper model, or to `off` to keep the first message as the title.
- **Tools from a service:** pick it on the Tools page, or name it under `connections:` in `data/workspace/goodbots.yaml`, such as `notes: { url: https://notes.example/mcp, token: NOTES_TOKEN }`, and [save the token](#environment) as `NOTES_TOKEN`. It has to speak MCP. Your agents have its tools from their next turn. One that signs you in itself needs no token: sign in on the Tools page. Google's want an app of your own: `gmail: { url: https://gmailmcp.googleapis.com/mcp/v1self, client: { id: 123.apps.googleusercontent.com, secret: GOOGLE_CLIENT_SECRET } }`, with the secret saved the same way.
- **On your phone:** open Channels and connect a Telegram bot of your own. You talk to your agents there, and approve what needs you. It answers only you, and needs no address that others can reach. Telegram's servers see what is written there.

## Your own tools

A tool is one file, `data/workspace/tools/<name>.ts`. Agents have it from their next turn, with no install and no restart:

```ts
import { tool, z } from "goodbots/tool";

export default tool({
  description: "Adds a client to the list, and says how many there are.",
  input: z.object({ name: z.string() }),
  secrets: ["CLIENTS_KEY"],
  execute: async ({ name }, { secrets, signal }) => {
    const response = await fetch("https://clients.example/api", {
      method: "POST",
      headers: { authorization: `Bearer ${secrets.CLIENTS_KEY}` },
      body: JSON.stringify({ name }),
      signal,
    });

    if (!response.ok) throw new Error(await response.text());

    return await response.json();
  },
});
```

- **Secrets:** a tool gets only the ones it names, [saved as files or set in the environment](#environment). An agent sees `[CLIENTS_KEY]` in place of the value.
- **Rules:** a tool runs without asking, unless `goodbots.yaml` says `default: ask`. To make one ask, write its name under `rules:` there, as `add-client: ask`.
- **In your editor:** once the file is there, `bun run tool` writes the types it imports beside it.
- **Try one:** `bun run tool add-client '{"name":"Tomi"}'` runs it as an agent would, and shows what it printed.
- **Problems:** a file goodbots can't load costs no other. `bun run tool` lists your tools and says what is wrong, and what to do.
- **Everything else**, packages and other languages included: [the guide](packages/tool/src/guide.md), which goodbots also puts beside your tools for your coding agent.

A tool runs as you: it can read what goodbots can. Write it, or read it, before you add it.

## Your data

`bun run dev` keeps everything in `data/`, which git ignores:

| Path                   | Holds                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `data/workspace/`      | Your agents, your tools and `goodbots.yaml`, as a git repository: each edit a version |
| `data/goodbots.sqlite` | Threads, projects, approvals and activity                                             |
| `data/secrets/`        | The keys you saved as files, and your sign-ins to the services agents use             |
| `data/chatgpt.json`    | Your ChatGPT sign-in, if you ran `bun run login:chatgpt`                              |

Delete `data/workspace` to start the workspace over, or `data/` to start everything over, keys included. The layout of a full install is in [ARCHITECTURE.md](ARCHITECTURE.md#install).

## Environment

Secrets and what is true of one machine come from the environment. Everything else is in `goodbots.yaml`.

A key can also be a file named after its variable in `data/secrets/`; the environment wins. To save one that only you can read, run this in the folder that holds `data/`, paste the key, then press Enter and Ctrl D:

```sh
sh -c 'umask 077; mkdir -p data/secrets; rm -f data/secrets/ANTHROPIC_API_KEY; cat > data/secrets/ANTHROPIC_API_KEY'
```

| Variable                                                           | For                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                                | `anthropic/` models                                                                                                                                                                                                                                       |
| `OPENROUTER_API_KEY`                                               | `openrouter/` models                                                                                                                                                                                                                                      |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`                                | `openai/` models; the URL points at any server that speaks OpenAI's API                                                                                                                                                                                   |
| `EXA_API_KEY`, `BRAVE_API_KEY`, `SEARXNG_URL`                      | Web search, with the first one set, in that order. With none set, agents search with Exa's free search, which needs no key and answers a limited number of searches a day. To turn search off, write `WebSearch: never` under `rules:` in `goodbots.yaml` |
| `TELEGRAM_BOT_TOKEN`                                               | Your bot's token. The Channels page saves it for you                                                                                                                                                                                                      |
| `GOODBOTS_API_TOKEN`                                               | The bearer token `/mcp` asks for                                                                                                                                                                                                                          |
| `GOODBOTS_HTTP_HOST`, `GOODBOTS_HTTP_PORT`, `GOODBOTS_HTTP_ORIGIN` | Where the built server listens, and the address you open it at                                                                                                                                                                                            |
| `GOODBOTS_WORKSPACE`, `GOODBOTS_DATABASE`, `GOODBOTS_CHATGPT_AUTH` | Where the workspace, the database and the ChatGPT sign-in live; `bun run dev` sets them to `data/`                                                                                                                                                        |
| `GOODBOTS_SECRETS`                                                 | The folder of the keys saved as files: `data/secrets` unless set                                                                                                                                                                                          |
| `GOODBOTS_TELEGRAM_URL`                                            | A Bot API server you run yourself, in place of Telegram's                                                                                                                                                                                                 |
| `GOODBOTS_CONTEXT_WINDOW`                                          | The window, in tokens, assumed for a model goodbots doesn't know: 128000 unless set                                                                                                                                                                       |
| `GOODBOTS_WEB_PRIVATE=allow`                                       | Lets agents read addresses on your own network and machine                                                                                                                                                                                                |
| `GOODBOTS_WEB_CONVERT_SECONDS`, `GOODBOTS_WEB_CONVERT_MEMORY_MB`   | The time and the memory turning one web page into text may take: 5 seconds and 512 MB unless set                                                                                                                                                          |

## Develop

`bun run check` formats, lints, type-checks and tests; run it before a pull request. [AGENTS.md](AGENTS.md) has the patterns the code follows, [ARCHITECTURE.md](ARCHITECTURE.md) the boundaries.

## License

[FSL-1.1-ALv2](LICENSE): use, modify and self-host it freely; don't sell it as a competing service. Each release becomes Apache 2.0 two years after it ships.
