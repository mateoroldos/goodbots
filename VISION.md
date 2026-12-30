# Vision

North star: you hand whole projects to agents you trust, and you always know where each one stands.

Promise: agents that work on their own and wait for you where you said to.

For: people who run a personal AI agent on their own machine or server, and want it to take real work off their hands without losing control of what it says or spends.

## The idea: projects, not chats

You don't ask an assistant one question at a time. You give an agent a project: plan a trip with a friend, send this month's invoices, build a feature. The agent moves it forward and keeps a one-sentence status of where it stands.

| Concept    | What it is                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Project    | A goal with its status, tasks, people, rules, files and activity                                                                 |
| Board      | A project's first tab: where it stands, who works now, what needs you, its tasks, what's next, its links, and its recent threads |
| Link       | A page on a project's Board that you or an agent keep at hand                                                                    |
| Task       | Something to do in a project, on its Board: to do, doing or done                                                                 |
| Agent      | An instruction file you write, with the connections and permissions it may use                                                   |
| Thread     | A conversation between you and an agent, usually inside a project                                                                |
| Schedule   | Work an agent does at a later date, once or again and again, each time in a thread of its own                                    |
| Model      | The language model an agent thinks with, from any provider: a key, never a rule                                                  |
| Tool       | What an agent can do: goodbots' own, a connection's, or a file you write                                                         |
| Connection | A service agents use, over MCP: email, a drive, GitHub, a messaging app                                                          |
| Channel    | Where you talk to your agents and approve besides the app, such as Telegram                                                      |
| Rule       | What an agent may do with a tool: run, ask after outside text, ask, or never                                                     |
| Approval   | An action waiting on you: what it does, why, and what it allows                                                                  |
| Proposal   | An agent's suggested change to its own instructions, shown as a diff                                                             |
| Version    | A change to an agent, skill, tool, note or setting: who, when, why; restorable                                                   |
| Activity   | Every step an agent took in a project: who, what, why, and under which rule                                                      |

When Tomi writes "Juli booked, Sofi hasn't yet", the agent updates the flights sheet on its own, rewrites the project's status, and drafts a reply to Tomi. The reply waits for you, because you set messages to ask first.

## Rules

- Agents act on their own. A tool asks first where a rule you wrote says so, and reading a page on a new site asks too.
- Every 10th time in a turn that an agent changes something outside goodbots with one tool, it asks whether to go on.
- What stays inside goodbots and you can undo, such as what an agent remembers or schedules, shows where it happened, with Undo.
- A thread that has read outside text, such as a web page, keeps that mark: a tool you set to ask after outside text asks there from then on. Without that rule, someone else's words can make an agent act. What such a thread saves, such as a memory, a status or a task, passes the mark to each thread that is given it, until you write it yourself or say it is correct.
- An approval says what it allows, never expires, and acts once however many times you approve it.
- Any agent can ask you through goodbots, not only yours: Claude Code or another harness sends its tool call and waits on your answer.
- Agents are text files you write. They learn by proposing a diff; they never edit themselves.
- Every action lands in the project's activity, with the rule that allowed it.
- The core knows no provider. Gmail and GitHub are connections like any other.
- Home starts with writing, and what needs you is always in sight. Clarity beats features.
- Self-hosted first: your data, agents and keys stay with you. The source is public under the FSL; each release becomes Apache 2.0 after two years.

## Order

1. The core loop with one agent: a project, a thread in the app, an approval, the activity.
2. Connections: one for messages, one for email, coding agents over ACP.
3. Channels: one, Telegram, where you talk to an agent and approve from your phone.
4. Proposals: agents suggesting changes to their instructions.
5. Whatever using 1 to 4 shows is missing.

## Not now

- Agents that edit themselves
- Teams, multiple users, a hosted cloud, serverless
- A marketplace of agents or connections
- Agents that write to other people in a channel: it reaches you alone
