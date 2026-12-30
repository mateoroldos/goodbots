<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/wordmark-on-dark.svg">
    <img src=".github/readme/wordmark-on-light.svg" alt="goodbots" width="340">
  </picture>
</p>

<h3 align="center">Agents you control. They work. You decide.</h3>

<p align="center">
  <a href="https://goodbots-website.mateoroldos19.workers.dev">Website</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="VISION.md">Vision</a> ·
  <a href="https://github.com/mateoroldos/goodbots/issues">Issues</a>
</p>

![A project in goodbots: its status, one thing waiting on you, its threads, and what its agent remembers](.github/readme/project.png)

goodbots is a self-hosted personal agent. Give it a project; it moves it forward and asks you only when it needs to. It is [pre-alpha](#status).

- **Projects, not chats.** Each one says in a sentence where it stands.
- **You set the rules.** Each tool runs on its own, asks you first, or never runs.
- **Approve from anywhere.** In the app, or in Telegram.
- **Work that repeats.** Ask for "every weekday at 7, check my trip", and [each run](docs/guide.md#schedules) is a thread of its own.
- **Send it files.** Photos, PDFs, recordings and text, in the app or in Telegram.
- **Any model.** Anthropic, OpenAI, OpenRouter, or your ChatGPT plan.
- **Your tools.** The web, services that speak MCP such as Linear and Notion, or [a file you write](docs/guide.md#your-own-tools).
- **Nothing hidden.** Read and forget what an agent remembers. Restore any version of it.

![An agent asks before it sends an email: who it goes to, what it says, and the rule that made it ask](.github/readme/approval.png)

<p align="center"><em>The real app, with a made-up project and scripted answers.</em></p>

## Run it

With [Docker](https://docs.docker.com/get-started/get-docker/) and its Compose 2.24 or later:

```sh
mkdir goodbots && cd goodbots
curl -O https://raw.githubusercontent.com/mateoroldos/goodbots/main/compose.yaml
docker compose up -d --wait
docker compose exec goodbots bun run open   # the link that signs you in
```

The guide says how to [update it and back it up](docs/guide.md#with-docker).

### From the code

You need Linux, [mise](https://mise.jdx.dev), git 2.28 or later, and about 1.8 GB.

```sh
git clone https://github.com/mateoroldos/goodbots.git
cd goodbots
mise trust && mise run setup   # bun, node and the dependencies
bun run dev:agent              # adds Randal, the example agent
bun run build
bun run start
```

In a second terminal, `bun run open` gives you the link that signs you in. Say hello to Randal, and paste a model's key when goodbots asks for one.

If your shell can't find `bun`, put `mise exec --` before it. To look around without a key, run `bun run dev:offline`: it only shows the interface, and its stand-in model repeats what you write.

The [guide](docs/guide.md) has the rest: your phone, other devices, models, schedules, tools and settings.

## Status

**Pre-alpha.** Everything above works today. It is tested on Linux only, and an update can mean starting your database over. A tool file you write runs as you, with no sandbox.

**Coming next:** tables, lists and notes on a project's Board. [Say what you miss](https://github.com/mateoroldos/goodbots/issues).

## Contribute

[AGENTS.md](AGENTS.md) has the commands and patterns, [ARCHITECTURE.md](ARCHITECTURE.md) the boundaries. Report a vulnerability [in private](SECURITY.md).

## License

Source-available under [FSL-1.1-ALv2](LICENSE): use, modify and self-host it freely; don't sell it as a competing service. Each release becomes Apache 2.0 two years after it ships.
