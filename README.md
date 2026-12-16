# goodbots

A self-hosted personal agent. Give it a project; it moves it forward and asks you only when it needs to.

You see what is waiting on you, what your agents are doing, and where each project stands. Anything that leaves your hands, like a message, a payment or a merge, waits for your approval unless a rule you wrote allows it.

## Status

Pre-alpha. It runs on your machine: threads with your agents, projects, and approvals that outside agents such as Claude Code ask for over MCP. What it stores may still change.

Its pages have no login, unlike MCP, which needs `GOODBOTS_API_TOKEN`: anyone who can reach its address can read your threads and approve as you. It listens on `127.0.0.1` only; if you set `GOODBOTS_HTTP_HOST` (and `GOODBOTS_HTTP_ORIGIN` to match) to reach it from elsewhere, put something in front that signs you in.

Why it exists and what it will and won't be: [VISION.md](VISION.md).

## License

[FSL-1.1-ALv2](LICENSE): use, modify and self-host it freely; don't sell it as a competing service. Each release becomes Apache 2.0 two years after it ships.
