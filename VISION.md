# Vision

North star: you hand whole projects to agents you trust, and you always know where each one stands.

Promise: agents that work on their own and wait for you on what matters.

For: people who run a personal AI agent on their own machine or server, and want it to take real work off their hands without losing control of what it says or spends.

## The idea: projects, not chats

You don't ask an assistant one question at a time. You give an agent a project: plan a trip with a friend, send this month's invoices, build a feature. The agent moves it forward and keeps a one-sentence status of where it stands.

| Concept    | What it is                                                                      |
| ---------- | ------------------------------------------------------------------------------- |
| Project    | A goal with its status, tasks, people, rules, files and activity                |
| Agent      | An instruction file you write, with the connections and permissions it may use  |
| Thread     | A conversation between you and an agent in the app, usually inside a project    |
| Model      | The language model an agent thinks with, from any provider: a key, never a rule |
| Connection | A door to the outside: a messaging app, email, a drive, GitHub, a coding agent  |
| Rule       | What an agent may do with a connection: on its own, ask you, or never           |
| Approval   | An action waiting on you: what it does, why, and what it allows                 |
| Proposal   | An agent's suggested change to its own instructions, shown as a diff            |
| Version    | A change to an agent, skill, note or setting: who, when, why; restorable        |
| Activity   | Every step an agent took in a project: who, what, why, and under which rule     |

When Tomi writes "Juli booked, Sofi hasn't yet", the agent updates the flights sheet on its own, rewrites the project's status, and drafts a reply to Tomi. The reply waits for you, because messages to Tomi ask first.

## Rules

- Agents read on their own. An action that changes or sends something outside goodbots asks first, unless a rule you wrote says otherwise.
- Asking is for what leaves goodbots or can't be undone. What stays inside and you can undo, such as what an agent remembers, happens at once unless a rule you wrote says otherwise: you see it where it happened, with Undo.
- A turn that read the web asks before it changes or sends anything outside goodbots, even when a rule allows it. The next turn starts without that mark.
- An approval says what it allows, never expires, and acts once however many times you approve it.
- Any agent can ask you through goodbots, not only yours: Claude Code or another harness sends its tool call and waits on your answer.
- Agents are text files you write. They learn by proposing a diff; they never edit themselves.
- Every action lands in the project's activity, with the rule that allowed it.
- The core knows no provider. WhatsApp, Gmail and Claude Code are connections like any other.
- Home starts with writing, and what needs you is always in sight. Clarity beats features.
- Self-hosted first: your data, agents and keys stay with you. The source is public under the FSL; each release becomes Apache 2.0 after two years.

## Order

1. The core loop with one agent: a project, a thread in the app, an approval, the activity.
2. Connections: one for messages, one for email, coding agents over ACP.
3. Proposals: agents suggesting changes to their instructions.
4. Whatever using 1 to 3 shows is missing.

## Not now

- Agents that edit themselves
- Teams, multiple users, a hosted cloud, serverless
- A marketplace of agents or connections
