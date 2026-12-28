<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/wordmark-on-dark.svg">
    <img src=".github/readme/wordmark-on-light.svg" alt="goodbots" width="320">
  </picture>
</h1>

A self-hosted personal agent. Give it a project; it moves it forward and asks you only when it needs to.

You see what is waiting on you, what your agents are doing, and where each project stands. An agent's tools run on their own; a rule you write makes one ask you first, or never run.

![A project in goodbots: its status, one thing waiting on you, its threads, and what its agent remembers](.github/readme/project.png)

## Status

Pre-alpha, and source-available. What it stores may still change, so an update can mean starting your database over.

**Works today**

- Projects, each with a status its agent keeps, and threads with your agents.
- Models from Anthropic, OpenAI, OpenRouter or a ChatGPT plan.
- Reading and searching the web, services that speak MCP such as Linear and Notion, and [tools you write](#your-own-tools).
- Rules for what runs on its own, what asks you first and what never runs.
- Approvals in the app and in Telegram, for your agents and for others, such as Claude Code, over MCP.
- Memory you can read and forget, and versions of each agent you can restore.

**Know before you run it**

- A tool file you write runs as you, with no sandbox.
- It is tested on Linux only.
- An install takes about 1.8 GB.

**Coming next**

- Schedules: work that starts on its own.
- Photos and PDFs in a thread.
- A Docker image.
- A project board.

Why it exists and what it will and won't be: [VISION.md](VISION.md).

![An agent asks before it sends an email: who it goes to, what it says, and the rule that made it ask](.github/readme/approval.png)

Both pictures are the real app. The project is made up, and the agent's answers are scripted.

## Run it

You need Linux, [mise](https://mise.jdx.dev), which installs the bun and node this repository pins, and git 2.28 or later, which keeps your agents' history.

```sh
git clone https://github.com/mateoroldos/goodbots.git
cd goodbots
mise trust && mise run setup   # bun, node and the dependencies
bun run dev:agent              # copies the example agent, Randal, into data/workspace/agents/
bun run build
bun run start
```

`bun` comes from mise: activate mise in your shell, or put `mise exec --` before each `bun` command.

goodbots answers at <http://127.0.0.1:4321>, and asks you to [sign in](#sign-in): run `bun run open` in a second terminal, in the same folder. Then write to Randal, and paste a key from Anthropic, OpenAI or OpenRouter where goodbots asks for one. It keeps the key once the provider answered. The Model page adds, replaces and removes keys later.

- **Without a key:** `bun run dev:offline` only shows the interface. Its stand-in model repeats what you write, and its files go in a scratch folder. It prints its address, a link that signs you in, and how to stop it.
- **Your own agent:** create and edit one in the app, or write its file. An agent is a markdown file, `data/workspace/agents/<id>.md`: a `name` in its frontmatter, a `face` if you like, then its instructions. [`workspace.example/agents/randal.md`](workspace.example/agents/randal.md) is one. goodbots reads the file again on each turn.
- **Another model:** choose a provider on the Model page, or set `model:` in `data/workspace/goodbots.yaml`, or in an agent's frontmatter, to `anthropic/<model>`, `openrouter/<model>`, `openai/<model>` or `chatgpt/<model>`. A list is tried in order when a provider fails. For a ChatGPT plan, run `bun run login:chatgpt` first. While none is named, agents think with `anthropic/claude-opus-5-5`.
- **Thread titles:** a new thread is named by its agent's model, from your first message: one more small request per thread, to the same provider. Set `titleModel:` in `goodbots.yaml` to a cheaper model, or to `off` to keep the first message as the title.
- **Tools from a service:** pick it on the Tools page, or name it under `connections:` in `data/workspace/goodbots.yaml`, such as `notes: { url: https://notes.example/mcp, token: NOTES_TOKEN }`, and [save the token](#environment) as `NOTES_TOKEN`. It has to speak MCP. Your agents have its tools from their next turn. One that signs you in itself needs no token: sign in on the Tools page. Google's want an app of your own: `gmail: { url: https://gmailmcp.googleapis.com/mcp/v1self, client: { id: 123.apps.googleusercontent.com, secret: GOOGLE_CLIENT_SECRET } }`, with the secret saved the same way.
- **On your phone:** open Channels and connect a Telegram bot of your own. You talk to your agents there, and approve what needs you. It answers only you, and needs no address that others can reach. Telegram's servers see what is written there.

## Sign in

`bun run open`, where goodbots runs, prints a link that signs one browser in. It works once, for 10 minutes; for your phone, scan the code under it. There is no password to choose or to lose: whoever can run commands there can make another link. A browser stays signed in until 30 days pass without you, or 90 in all. The Devices page lists them, and signs any of them out at once. On an `https://` address it also adds a passkey: from then on your face, your finger or your screen lock signs you in, without a link.

To open goodbots from another device, give it an `https://` address: goodbots refuses to start on plain `http://`, except on the computer it runs on. With [Tailscale](https://tailscale.com), `tailscale serve --bg 4321` gives the built server one; start it with `GOODBOTS_HTTP_ORIGIN` set to that address, such as `https://<computer>.<tailnet>.ts.net`.

- **Another proxy** works too, if it passes the `Host` header on as it came. goodbots keeps listening on `127.0.0.1` behind it.
- **A name of its own:** a browser sends the cookie that signs you in to every port of a host, so share the name only with what you trust.
- **Agents you don't run here** come in at `/mcp`, with `GOODBOTS_API_TOKEN` and never your sign-in.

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

A tool runs as you, with no sandbox: it can read, change and send whatever you can. Write it, or read it, before you add it.

## Your data

goodbots keeps everything in `data/`, which git ignores:

| Path                   | Holds                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `data/workspace/`      | Your agents, your tools and `goodbots.yaml`, as a git repository: each edit a version |
| `data/goodbots.sqlite` | Threads, projects, approvals and activity                                             |
| `data/secrets/`        | The keys you saved as files, and your sign-ins to the services agents use             |
| `data/chatgpt.json`    | Your ChatGPT sign-in, if you ran `bun run login:chatgpt`                              |

Delete `data/workspace` to start the workspace over, or `data/` to start everything over, keys included. The layout of a full install is in [ARCHITECTURE.md](ARCHITECTURE.md#install).

## Environment

Secrets and what is true of one machine come from the environment. Everything else is in `goodbots.yaml`.

A key can also be a file named after its variable in `data/secrets/`; the environment wins. The Model page writes the ones of model providers, and the Channels page a bot's token. To save another that only you can read, run this in the folder that holds `data/`, paste the key, then press Enter and Ctrl D:

```sh
sh -c 'umask 077; mkdir -p data/secrets; rm -f data/secrets/EXA_API_KEY; cat > data/secrets/EXA_API_KEY'
```

| Variable                                                           | For                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                                | `anthropic/` models                                                                                                                                                                                                                                       |
| `OPENROUTER_API_KEY`                                               | `openrouter/` models                                                                                                                                                                                                                                      |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`                                | `openai/` models; the URL points at any server that speaks OpenAI's API                                                                                                                                                                                   |
| `EXA_API_KEY`, `BRAVE_API_KEY`, `SEARXNG_URL`                      | Web search, with the first one set, in that order. With none set, agents search with Exa's free search, which needs no key and answers a limited number of searches a day. To turn search off, write `WebSearch: never` under `rules:` in `goodbots.yaml` |
| `TELEGRAM_BOT_TOKEN`                                               | Your bot's token. The Channels page saves it for you                                                                                                                                                                                                      |
| `GOODBOTS_API_TOKEN`                                               | The bearer token `/mcp` asks for                                                                                                                                                                                                                          |
| `GOODBOTS_HTTP_HOST`, `GOODBOTS_HTTP_PORT`, `GOODBOTS_HTTP_ORIGIN` | Where the built server listens, and the address you [open it at](#sign-in)                                                                                                                                                                                |
| `GOODBOTS_WORKSPACE`, `GOODBOTS_DATABASE`, `GOODBOTS_CHATGPT_AUTH` | Where the workspace, the database and the ChatGPT sign-in live: in `data/`, unless set                                                                                                                                                                    |
| `GOODBOTS_SECRETS`                                                 | The folder of the keys saved as files: `data/secrets` unless set                                                                                                                                                                                          |
| `GOODBOTS_TELEGRAM_URL`                                            | A Bot API server you run yourself, in place of Telegram's                                                                                                                                                                                                 |
| `GOODBOTS_CONTEXT_WINDOW`                                          | The window, in tokens, assumed for a model goodbots doesn't know: 128000 unless set                                                                                                                                                                       |
| `GOODBOTS_WEB_PRIVATE=allow`                                       | Lets agents read addresses on your own network and machine                                                                                                                                                                                                |
| `GOODBOTS_WEB_CONVERT_SECONDS`, `GOODBOTS_WEB_CONVERT_MEMORY_MB`   | The time and the memory turning one web page into text may take: 5 seconds and 512 MB unless set                                                                                                                                                          |

## Develop

`bun run dev` is for changing goodbots: it answers at <http://localhost:5173> and shows your edits as you save. It uses the same `data/`, so stop `bun run start` first.

In `bun run dev:offline`, a message `call <Tool> {json}` makes the stand-in model call that tool, and a stand-in Telegram takes what you write with `curl`.

`bun run check` formats, lints, type-checks and tests; run it before a pull request. [AGENTS.md](AGENTS.md) has the patterns the code follows, [ARCHITECTURE.md](ARCHITECTURE.md) the boundaries.

## Security

Report a vulnerability [in private](SECURITY.md), never in an issue.

## License

Source-available under [FSL-1.1-ALv2](LICENSE): use, modify and self-host it freely; don't sell it as a competing service. Each release becomes Apache 2.0 two years after it ships.
