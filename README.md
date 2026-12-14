# goodbots

A self-hosted personal agent. Give it a project; it moves it forward and asks you only when it needs to.

You see what is waiting on you, what your agents are doing, and where each project stands. Anything that leaves your hands, like a message, a payment or a merge, waits for your approval unless a rule you wrote allows it.

## Status

Pre-alpha. You can start a thread with an agent in the browser and talk to it; nothing leaves the install yet.

## Run

```sh
mise run setup
ANTHROPIC_API_KEY=… bun run dev
```

Open `http://localhost:5173`. The server listens on `127.0.0.1:4321`, keeps its database in `data/`, and reads agents from `workspace.example/agents/`.

Why it exists and what it will and won't be: [VISION.md](VISION.md).

## License

[FSL-1.1-ALv2](LICENSE): use, modify and self-host it freely; don't sell it as a competing service. Each release becomes Apache 2.0 two years after it ships.
