# Guide

What you can do once goodbots [runs](../README.md#run-it).

## Sign in

`bun run open`, where goodbots runs, prints a link that signs one browser in. It works once, for 10 minutes; for your phone, scan the code under it. There is no password to choose or to lose: whoever can run commands there can make another link. A browser stays signed in until 30 days pass without you, or 90 in all. The Devices page lists them, and signs any of them out at once. On an `https://` address it also adds a passkey: from then on your face, your finger or your screen lock signs you in, without a link.

## With Docker

goodbots is one container, and all it keeps is in one volume, `data`. Run these in the folder that holds `compose.yaml`:

| To                | Run                                                  |
| ----------------- | ---------------------------------------------------- |
| Sign in           | `docker compose exec goodbots bun run open`          |
| See its log       | `docker compose logs -f`                             |
| Stop, start       | `docker compose stop`, `docker compose up -d --wait` |
| Update            | `docker compose pull && docker compose up -d --wait` |
| Delete everything | `docker compose down --volumes`                      |

Put `docker compose exec goodbots` before any command this guide gives, and read `data/` as `/data/`; goodbots' own pages show theirs with it. Only `bun run tool` needs the code; the Tools page says what is wrong with a tool.

**Back up before you update.** An update can mean starting your database over. This prints the version you run, to note down, and makes a copy only you can read, as it holds your keys. Copy `.env` too, if you have one. goodbots makes [a copy of its database](#your-data) by itself, but not of your keys, your agents or your files:

```sh
docker image inspect ghcr.io/mateoroldos/goodbots:edge --format 'sha-{{index .Config.Labels "org.opencontainers.image.revision"}}'
docker compose stop
sh -c 'umask 077; docker compose run --rm --no-deps -T --entrypoint tar goodbots -C /data -cz . > backup.tgz'
docker compose up -d --wait
```

To go back, write that version in `.env`, as `GOODBOTS_TAG=sha-…`. Then check that the copy can be read, and put it in place of what is there:

```sh
tar -tzf backup.tgz
docker compose down --volumes
docker compose run --rm --no-deps -T --entrypoint tar goodbots -C /data -xz < backup.tgz
docker compose up -d --wait
```

- **Settings** go in a file named `.env` beside `compose.yaml`: `GOODBOTS_HTTP_PORT` to move it from 4321, `GOODBOTS_HTTP_ORIGIN` for [another device](#on-another-device), and any of [the others](#environment) but the paths. Run `docker compose up -d --wait` after each change: a restart doesn't read `.env` again.
- **A version:** `edge` is the latest code that passed its checks. `GOODBOTS_TAG` keeps you on one until you remove it.
- **A key** you'd rather not write in `.env`: run `docker compose exec goodbots sh -c 'umask 077; mkdir -p /data/secrets; cat > /data/secrets/EXA_API_KEY'`, paste it, then press Enter and Ctrl D.
- **Your files:** `docker compose cp goodbots:/data/workspace .` copies your agents, tools and `goodbots.yaml` out. To put one in, as the user goodbots runs as:

  ```sh
  docker compose exec -T goodbots sh -c 'mkdir -p /data/workspace/tools && cat > /data/workspace/tools/add-client.ts' < add-client.ts
  ```

- **Inside, `localhost` is the container.** A model server on your computer is at `host.docker.internal`, and has to listen on more than `127.0.0.1`; on Linux, also add `extra_hosts: ["host.docker.internal:host-gateway"]` to `compose.yaml`. A firewall there can still block it, and a rule for `docker0` isn't enough, as Compose gives goodbots a network of its own. With `ufw` and Ollama's port: `sudo ufw allow proto tcp from 172.16.0.0/12 to any port 11434`.
- **It isn't a sandbox:** a tool can't reach your computer's files, but it can read all that goodbots keeps, keys included.

## On your phone

Open Settings, then Channels, and connect a Telegram bot of your own. You talk to your agents there, and approve what needs you. Send it voice notes, photos, PDFs and text files too, also ones you forward. It answers only you, and needs no address that others can reach. Telegram's servers see what is written there.

## On another device

To open goodbots from another device, give it an `https://` address: goodbots refuses to start on plain `http://`, except on the computer it runs on. With [Tailscale](https://tailscale.com), `tailscale serve --bg 4321` gives the built server one; start it with `GOODBOTS_HTTP_ORIGIN` set to that address, such as `https://<computer>.<tailnet>.ts.net`.

- **Another proxy** works too, if it passes the `Host` header on as it came. goodbots keeps listening on `127.0.0.1` behind it.
- **A name of its own:** a browser sends the cookie that signs you in to every port of a host, so share the name only with what you trust.
- **Agents you don't run here** come in at `/mcp`, with `GOODBOTS_API_TOKEN` and never your sign-in.

## Your agents

Create and edit an agent in the app, or write its file. An agent is a markdown file, `data/workspace/agents/<id>.md`: a `name` in its frontmatter, a `face` if you like, then its instructions. [`workspace.example/agents/randal.md`](../workspace.example/agents/randal.md) is one. goodbots reads the file again on each turn.

You can also ask an agent to change its own instructions, such as "Add to your instructions that you answer in Spanish". Say "instructions": without the word it can't. The thread shows the change, with Undo. It refuses once the thread holds outside text, such as a web page, or while goodbots can't save versions: ask in a new thread, or edit the agent yourself.

## What agents remember

When you mention something that will still matter later, such as a date, a decision or how you want things done, your agent keeps it for its other threads: those of the same project, or all of them. It decides by itself, so it can miss one, or keep one you don't need. It can also fill in what you left out: "the 10th" may be kept as "10 January". Glance at what it kept.

The thread shows what it kept, and lets you forget it there. The Memory page lists every memory: press one to correct it. One you forgot can come back. An agent can also ask before it keeps something, or never do it: choose that on its page, under what it can use.

## Models

Choose a provider on the Model page, or set `model:` in `data/workspace/goodbots.yaml`, or in an agent's frontmatter, to `anthropic/<model>`, `openrouter/<model>`, `openai/<model>` or `chatgpt/<model>`. A list is tried in order when a provider fails. For a ChatGPT plan, run `bun run login:chatgpt` first. While none is named, agents think with `anthropic/claude-opus-5-5`.

The Model page adds, replaces and removes keys. It keeps a key once the provider answered.

A new thread is named by its agent's model, from your first message: one more small request per thread, to the same provider. Set `titleModel:` in `goodbots.yaml` to a cheaper model, or to `off` to keep the first message as the title.

## Files

Add files to a message with the + in its box, or paste or drop them: up to ten, each of 20 MB at most.

- **Pictures:** JPEG, PNG, WebP or GIF. The agent gets each made smaller, without the place and the camera a photo names.
- **PDFs:** the agent gets the text of each page. A page with next to none, such as a scan, stamped or not, goes as a picture, the first 20 of them; the file says when there are more. Charts, photos and filled-in fields on a page of text are left out. One with a password is refused.
- **Recordings:** MP3, M4A, OGG, WAV, FLAC. OpenAI, OpenRouter or ChatGPT writes out what is said, whichever you have a key or a plan for, and the agent gets the text. The provider of the agent's own model goes first, then the others in that order, each only when the one before it fails. The file says who did it. OpenAI doesn't document the address ChatGPT takes recordings at, so that can stop working, and marks each to be kept for 30 days. `transcribe:` in `goodbots.yaml` names the model to ask instead, such as `openrouter/openai/whisper-large-v3-turbo`, or `off`. A server of your own, set with `OPENAI_BASE_URL`, is asked only when you name its model there.
- **Text:** notes, CSV, code. The agent gets the start of a long one, and reads on when it needs to.

The provider of the agent's model gets what the agent gets. What a file says counts as text from outside goodbots, so your rules that ask after outside text ask in that thread. When the agent's model doesn't take pictures, the thread says so.

The Files page lists every file you sent, by project, each with its thread. Delete one there or in its thread, and goodbots wipes it and the text it took from it. The thread keeps its name, your messages, with the words of a voice note, and what the agent wrote about it. What the agent remembered stays too, until you delete the memory. What a provider was sent already, and the copy Telegram has of a file you sent there, are not goodbots' to delete.

## Schedules

Ask an agent for work to do later: once, such as "tomorrow at 9, remind me to call the hotel" or "in 20 minutes, check the oven", or again and again, such as "every weekday at 7, check my trip", "every 2 hours, check my mail" or "on the first of each month, remind me to pay rent". Each run is a thread of its own, and the Schedules page shows what came back.

goodbots has to be running: a time that passes while it is off runs late if it is nearer than the next one, and shows as missed if not. A schedule for one date always runs, late if it must, and ends by itself. One that runs every few minutes or hours, 5 minutes at the shortest, just goes on from when goodbots is back; its page says how many runs a day it makes, as each one costs. A monthly one runs on the last day of a month without its day, such as the 31st in April. Times are in your time zone, which goodbots takes from your browser when you first open it and keeps as `timezone: Europe/Madrid` in `goodbots.yaml`. Change it there, on Schedules, or in Settings under General when you move: the schedules you have keep theirs.

## Tools from a service

Pick a service on the Tools page, or name it under `connections:` in `data/workspace/goodbots.yaml`, such as `notes: { url: https://notes.example/mcp, token: NOTES_TOKEN }`, and [save the token](#environment) as `NOTES_TOKEN`. It has to speak MCP. Your agents have its tools from their next turn. One that signs you in itself needs no token: sign in on the Tools page. Google's want an app of your own: `gmail: { url: https://gmailmcp.googleapis.com/mcp/v1self, client: { id: 123.apps.googleusercontent.com, secret: GOOGLE_CLIENT_SECRET } }`, with the secret saved the same way.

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
- **Everything else**, packages and other languages included: [the guide](../packages/tool/src/guide.md), which goodbots also puts beside your tools for your coding agent.

A tool runs as you, with no sandbox: it can read, change and send whatever you can. Write it, or read it, before you add it.

## Your data

goodbots keeps everything in `data/`, which git ignores:

| Path                   | Holds                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `data/workspace/`      | Your agents, your tools and `goodbots.yaml`, as a git repository: each edit a version |
| `data/goodbots.sqlite` | Threads, projects, approvals and activity                                             |
| `data/backups/`        | A copy of the database from before each update that changed it, the last three        |
| `data/files/`          | The files you gave agents                                                             |
| `data/secrets/`        | The keys you saved as files, and your sign-ins to the services agents use             |
| `data/chatgpt.json`    | Your ChatGPT sign-in, if you ran `bun run login:chatgpt`                              |

A copy keeps what you deleted since, such as a memory or what an agent read of a file, until three newer ones replace it. Delete it sooner by hand.

A copy leaves out your files. Put one back, and a file you sent since stays in `data/files/`, in no thread. One you deleted since is back in its thread by name only.

To put a copy back, stop goodbots, go back to the version you ran then, and run this in the folder that holds `data/`:

```sh
rm -f data/goodbots.sqlite-wal data/goodbots.sqlite-shm
cp data/backups/<name>.sqlite data/goodbots.sqlite
```

In Docker, write the version in `.env` first, as [above](#with-docker), and run both through the container:

```sh
docker compose stop
docker compose run --rm --no-deps --entrypoint ls goodbots /data/backups
docker compose run --rm --no-deps --entrypoint sh goodbots -c 'cd /data && rm -f goodbots.sqlite-wal goodbots.sqlite-shm && cp backups/<name>.sqlite goodbots.sqlite'
docker compose up -d --wait
```

Delete `data/workspace` to start the workspace over, or `data/` to start everything over, keys included. The layout of a full install is in [ARCHITECTURE.md](../ARCHITECTURE.md#install).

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
| `GOODBOTS_COMMAND_PREFIX`                                          | What goodbots' pages put before each command they show, for a container: `compose.yaml` sets it                                                                                                                                                           |
| `GOODBOTS_TELEGRAM_URL`                                            | A Bot API server you run yourself, in place of Telegram's                                                                                                                                                                                                 |
| `GOODBOTS_CONTEXT_WINDOW`                                          | The window, in tokens, assumed for a model goodbots doesn't know: 128000 unless set                                                                                                                                                                       |
| `GOODBOTS_WEB_PRIVATE=allow`                                       | Lets agents read addresses on your own network and machine                                                                                                                                                                                                |
| `GOODBOTS_WEB_CONVERT_SECONDS`, `GOODBOTS_WEB_CONVERT_MEMORY_MB`   | The time and the memory turning one web page into text may take: 5 seconds and 512 MB unless set                                                                                                                                                          |

## Change goodbots

`bun run dev` answers at <http://localhost:5173> and shows your edits as you save. It uses the same `data/`, so stop `bun run start` first. [AGENTS.md](../AGENTS.md) has the other commands.
