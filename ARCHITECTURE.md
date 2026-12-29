# Architecture

goodbots is one process per install that owns one data folder. You reach it through the web app, served by that process, or through a channel; agents reach the outside world through connections.

## Layers

| Workspace         | Owns                                                                                                                                  | Internal dependencies           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `packages/domain` | Values, schemas and decisions that mean the same everywhere: projects, threads, rules, approvals                                      | None                            |
| `packages/core`   | Operations and the ports they need: run a turn, request an approval, record activity                                                  | Domain                          |
| `packages/ui`     | The interface's theme, fonts, logo and shadcn-svelte components, shared by the app and the website                                    | None                            |
| `packages/face`   | An agent's face, drawn and picked, and the names to start one with, shared by the app and the website                                 | Domain, ui                      |
| `packages/net`    | Which addresses goodbots may reach, and a request that goes to the address that was checked and no other                              | None                            |
| `packages/worker` | A worker for a job that could take too long or too much memory, given up on when it does                                              | None                            |
| `packages/tool`   | What goodbots writes in `tools/`: `goodbots/tool`, which your tools import, and the program that runs one                             | None                            |
| `adapters/*`      | One technology each (SQLite, git, a model provider, a connection), translated into core's ports, or a protocol that drives core (MCP) | Core, domain, net, tool, worker |
| `apps/web`        | The process: picks adapters, runs agents, serves the interface, `/api` and `/mcp`                                                     | Any                             |
| `apps/website`    | The public landing page: static Astro, served from Cloudflare                                                                         | Domain, face, ui                |

```text
apps/web ──► adapters/* ──► core ──► domain
```

Domain and core never import SQL, git, a model SDK or a provider's client.

## One process, one writer

- The server is the only writer of the database: a second goodbots on the same one refuses to start. The workspace's files you can also edit, and commit, yourself. Every client goes through core in that process: the web app through remote functions, agents goodbots doesn't run through MCP at `/mcp`, the CLI and integrations through `/api`. `/mcp` and `/api` take the bearer token in `GOODBOTS_API_TOKEN`.
- Each thread runs one turn at a time. A message that arrives during a turn joins it at the agent's next step, or once you decide when it waits on you. One that arrives as the turn takes its last step starts the next turn.
- A turn runs on when the page that sent it closes; it ends interrupted only when you stop it or goodbots stops, and keeps what the agent had written.
- When the last model in an agent's list fails for a reason that may pass, the turn waits a little and asks them all again, from the steps stored: goodbots itself never runs a call twice.
- An agent reads each message of yours after the date and time you sent it, in the zone `goodbots.yaml` names or the machine's. The prompt builds it from the stored message, so it is the same each time and the provider's cache stays good.
- Schedules live in the database and run inside the server, which looks for dates that came every ten seconds. A date runs once at most: its run is stored with the schedule's next date before its thread starts, and the thread takes its id from the run. Of the dates that passed while goodbots was off, the last one still runs when it is nearer than the next; the others show as missed. A schedule with one date runs however late, as a reminder that vanishes is worse than a late one, and ends in the same write. A date that comes while the run before is going, or waits on you, is skipped; an only date waits instead. Dates a wait apart, as every 5 minutes, leave no missed or skipped row: the next one is counted from now.
- A run is a turn no message of yours started, so its agent has no tools for schedules there. What a schedule asks can hold only web addresses you wrote or a search gave, as its runs read those without asking, and it carries the mark of the outside text its thread had read.
- Connections sit behind ports, so one that needs its own process can move out without changing core.

## Install

goodbots runs from its Docker image, or from a clone of this repository, built on the machine it runs on. Its data folder, a volume in Docker, plus any secrets you set in the environment, is all there is to back up or move; stop goodbots before you copy it:

```text
data/
├── workspace/            a git repository
│   ├── goodbots.yaml     settings, such as the default model; marks the folder as a workspace
│   ├── agents/*.md
│   ├── skills/
│   └── tools/*.ts        your own tools
├── goodbots.sqlite
├── goodbots.sqlite.lock  empty; held while goodbots runs
├── files/                the files you gave agents, each as it came and as an agent gets it
├── secrets/              keys and sign-ins, readable only by the user goodbots runs as
├── sign-in/              the links that sign a browser in and weren't used yet, as hashes
└── backups/              copies of the database, one before each upgrade's migrations
```

- An empty data folder is enough to start: the server fills it, and setup happens in the browser.

A setting has one home, the first row that fits:

| The setting                         | Home                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| Is a secret, or true of one machine | The environment, or for a key a file of its name in `secrets/`; the environment wins |
| Is something you'd want in a diff   | The workspace: `goodbots.yaml` or a file's frontmatter                               |
| Is something that happened          | The database                                                                         |

A model provider's key and a channel's bot token can come through the browser, as goodbots answers only over https or on its own machine. The service has to answer with it before it is saved, no page gets more of it back than a key's last four characters, and one set in the environment is never written over.

`goodbots.yaml` holds the workspace's settings under a format `version`, the default `model` among them, and no environment variable overrides one. A turn reads it once, with its agent, so the version the turn records holds the settings it ran on. goodbots never refuses to start over it: a setting it can't read takes its default and becomes a warning. Its `connections:` block names the services agents use, each with a web address or a program to run, and holds the names of their secrets, never the secrets, nor the name of a key goodbots itself uses. One that goodbots can't read becomes a warning that never repeats what it says, and the others still work. goodbots refuses a line where it can tell a secret is written, but a key inside an address's path looks like any other path: keep such an address out of a workspace you share. Its `rules:` block holds the install's rule per tool, with the keys an agent's file uses: the agent's file is read first, and in each file a tool's own line comes first, then its connection's, `linear__*`, then `default`, which covers the tools without either; except that an install's `never` is a floor no agent's line loosens. A `default` or a connection's line that asks covers only tools that change something outside goodbots, so searches, page reads, memory and a project's status go on without asking. A rule for a name that is none of goodbots' own tools and starts with no connection's name becomes a warning, in an agent's file too, where it goes to the log: it does nothing unless another tool from outside goodbots has that name. In `goodbots.yaml`, a rule line goodbots can't read asks, and of two lines for one tool the strictest applies. A `*` stands only for a connection's tools: anywhere else it may cover any tool, so every tool asks. An agent's file with any of these is skipped, with a warning in the log and on the Agents page, and so is one with a rule outside its `rules:` block, as under `Rules:`, or for a tool's name in another case, since a `never` would be lost; any other line it doesn't know is only a warning. While `goodbots.yaml`, its `rules:` block or its `default` can't be read, or it has a rule outside that block or a tool's name in another case, every tool asks unless its agent's line is stricter, since a `never` may be among the lines goodbots can't see; an agent's page says which line to fix.

## Signing in

goodbots is one person's, so there are no accounts and one level of access: a browser that is signed in does all you can, and one that isn't gets nothing, on your own computer too. A chat you linked in a [channel](#channels) talks to your agents and approves too: unlinking ends that, and signing browsers out doesn't.

- **The way in is the shell.** Who can write in goodbots' data folder already holds everything, so that is what proves you are you. `bun run open` leaves the hash of a new token in `sign-in/`, and prints a link with the token after its `#`, which browsers never send or log. The first to bring it deletes the file and is signed in. The server never prints a link: logs are kept, and read by others.
- **A passkey** saves the next trip to the shell. It is added within ten minutes of a sign-in, as whoever adds one is in for good, and answers only where it was made: its host, and goodbots' exact address. It has to check who you are each time. A challenge is signed and carries its end, so none is kept for a stranger who asks; one that was answered counts once. Removing a passkey signs out every device it signed in.
- **A device** is one browser. The database holds its name and the hash of its token, never the token. It ends 30 days after its last use and 90 after its sign-in, or when it is signed out, which also ends every link not used yet and the page it has open.
- **One gate.** `hooks.server.ts` refuses all that comes without a device, except the paths `Gate` lists: a new route is closed until you name it there. What comes without one is 2 MB at most, where a device can send a file. It decides on the address the request came with, never on `event.url` or `event.route`, which a header can set.
- **Other sites** can link to a page here and do nothing else. A write has to come from goodbots' own address, to the port.
- **https, or this computer.** goodbots doesn't start with another address: plain http carries the cookie in the clear.
- **What it doesn't stop:** a program that runs as goodbots' user can sign itself in, and your own tools do. Run goodbots as a user of its own to keep it from your other programs.

## Storage

Two stores, each holding what it is good at:

| Store             | Holds                                                                    | Why                                          |
| ----------------- | ------------------------------------------------------------------------ | -------------------------------------------- |
| Workspace (git)   | What you write and would want in a diff: agents, skills, tools, settings | Diffs, review, restore, opt-in GitHub backup |
| Database (SQLite) | What happens: projects, threads, messages, approvals, activity, memories | Queries, transactions, one file to back up   |

- Every write that changes the install beyond the conversation (a project created, a thread started, an approval decided) appends to the activity log in the same transaction: who, what, why, and under which rule. A workspace change can't share that transaction: it makes its activity id, commits, then writes the activity with the commit id. Messages are their own record. A call that changes something outside goodbots without asking you is written there before it runs, with its params and the rule that let it. A step is stored only when it ends, so if goodbots stops in between, the next start puts such a call back in its thread as one that may have run.
- What an agent remembers lives in the database, never in the workspace: a version in git is for good, and deleting a memory deletes it with every state it was in, except from the copies in `backups/`, which stay as they are until newer ones replace them. Forgetting one only hides it from threads, so it can come back; deleting is yours alone, never a tool. The activity log names a memory by id and never holds its words. A memory belongs to one project, whose threads read it, or to none, and then every thread reads it.
- A file you give an agent is a row in the database and a folder in `data/files/`, by its id: a message holds the id and the name. Only `FileStore`'s adapter touches those folders. Sending the message ties the file to its thread, and one you never send is deleted after a day. What a file is comes from its bytes, never its name. A model gets what goodbots made of it: a picture of at most 1,568 pixels a side, without what the camera wrote in it, such as where you were. Of a text, the message gives the first 50,000 characters at most, or less in a small window, and `ReadFile` the rest, of its own thread's files only. Of a PDF it gets the text, and a picture of the first 20 pages with next to none, or with little on an image that covers the page; one message shows 40 pictures at most, or fewer in a small window. PDFs are read in a worker, and goodbots stops waiting when one takes over a minute or a gigabyte. A crafted one can still keep a core busy until goodbots restarts. A recording goes to a provider goodbots has a key for, without the name it came with: first the one of the agent's own model, and to the next when that one fails. The file keeps the text and who wrote it out. A model whose provider says it takes no pictures gets none, only their names, and so does one that refuses them, asked once more; the thread then says which model it was. A thread's older pictures leave the prompt when it is summarised, for its size or past 40 of them; their names stay. The browser shows that picture too, and saves the file itself, as a file opened there could act as you.
- Ids are a type prefix plus a UUIDv7 (`prj_…`), so an id says what it points to and sorts by creation time.
- An agent's id is its file's name without `.md` (`randal` for `agents/randal.md`), so renaming the file renames the agent, and threads stored with the old id show their agent as missing.
- `adapters/database-sqlite` defines the tables with drizzle and runs queries through `@effect/sql-sqlite-bun`. After changing its schema, generate the migration with drizzle-kit; migrations are append-only once on `main`. goodbots runs them as it starts, and refuses a database that has one it doesn't know, which a newer goodbots wrote. A database that is behind is first copied into `backups/`, and the last three copies stay. When the copy can't be made, goodbots doesn't start.
- The database sits behind core's ports, so a Postgres adapter can replace SQLite without touching core. Queries stay portable so that move stays small: text ids, ISO timestamps, JSON as text, `ON CONFLICT` and `RETURNING`.

## Versions

A version is a commit in the workspace. The interface says version, History and Restore, never commit.

- Each edit is one commit, made by the server, with the actor, the reason and trailers that name its activity and thread. An accepted proposal is a commit.
- Restore commits the old content again, with a trailer naming the version it came from; "who wrote this line" follows that trailer to the author.
- goodbots never rewrites history: the database stores commit ids.
- A thread records the commit it started on. A turn records the commit it started on and, when it goes on after an approval, the commit it went on with: it reads its agent again then. Before each of these, edits made in another program are committed as "Edited outside goodbots", so the commits hold the exact instructions the turn followed.
- When those edits can't be saved, because git fails or you are part way through a merge or rebase, the turn runs without a version and the log says why.
- Commits made outside goodbots are versions too. goodbots keeps the latest version it answered under `refs/goodbots/last-seen`, and when the history stops holding that one, because you rewrote it or switched branch, the old one under `refs/goodbots/kept/`, so git never deletes a version a thread or turn recorded. Asking you about a rewrite comes with History.
- A save is refused if the file changed since you opened it.
- Backup to GitHub is opt-in and pushes every version. On a conflict it pauses and asks you; it never merges silently.

One adapter runs the git CLI. On a machine without git 2.28 or later, goodbots runs with History off: edits save without a version, and History says what it needs.

- goodbots' own git calls take turns. It waits for a lock another program holds, then names it; it never removes one.
- Git runs with goodbots' own config, never yours: `safe.directory` set, hooks off, the author and committer set on each commit. The workspace's own `.git/config` still applies, so goodbots saves no versions while it holds a key outside the ones goodbots accepts: a filter, a hook or a driver there runs a command.
- Agents never write `.git/`: a setting there can run code.
- A version holds what the agent read. The agent reader reads only what a version can hold: a plain file of at most 1 MiB, never a link or a pipe, and no `agents/` that is a link. When the version doesn't hold a file it reads, because git ignores it or was told not to watch it, you stopped tracking it, it isn't text or its name says it holds a secret, the turn runs and records no version.
- goodbots commits only what a workspace is made of: `goodbots.yaml`, `.gitignore`, `.gitattributes`, and text files under a size cap in `agents/`, `skills/`, `memory/` and `tools/`. It leaves out `node_modules/`, and the files goodbots wrote in `tools/` until you change them. A file whose name says it holds a secret (`.env`, `*.pem`, `id_rsa`, `credentials*.json`) is never committed, since a version can't be taken back. Neither is `goodbots.yaml` while goodbots can't read all of it, a connection or a setting, as a secret may be written there: turns go on without a version until it is fixed. When `goodbots.yaml` is a link, a version holds where it leads, not the settings there.
- A daily job runs `git commit-graph write --reachable --changed-paths`, which keeps a file's History fast, then `git gc --auto`.

## Your own tools

A file in the workspace's `tools/` is a tool: `adapters/own-tools` gives them to core as one `ToolSource`. They are read when a turn starts, and again only once something in the folder changed.

- Each call, and each reading of a file, runs in a Bun process of its own, in `tools/`: a crash or a loop there costs no more than that call. The server never imports a tool.
- The process gets only the variables a program needs to run, and by its input the secrets the tool names. No key of goodbots' is in its environment, and a `.env` or `bunfig.toml` there is not read.
- It isn't a sandbox. A tool runs as goodbots' user and can read what that user can, `data/secrets/` and the database included. A package it imports can too. No agent's tool writes in `tools/`.
- A call has two minutes and a file ten seconds to load; then the process is killed with all it started. Stop and goodbots' own shutdown do the same, one second after they ask through `signal`. When goodbots itself is killed, a running tool notices within a second and ends the same way, unless it is stuck in a loop: that one runs until you end it. What a tool starts in a session of its own (`detached`) always escapes.
- A field the input's schema doesn't have is refused before the tool runs, unless the schema allows others: a misspelt `dryRun` can't be dropped without a word.
- A call that threw failed. One that ended without an answer after `execute` started, or returned what no text holds, may have done what it was asked: the agent reads that, unless the tool is `readOnly`.
- A secret's value is replaced by its name in answers, errors and what a tool prints, before anything is stored or logged. That catches a value repeated as it is, URL-encoded or inside JSON, of four characters or more; not one a tool splits, hashes or encodes another way.
- What a tool prints goes to goodbots' log, its first 64,000 characters. `bun run tool` shows it: the same code as a turn's calls, beside a running goodbots or without one.
- goodbots writes `tools/node_modules/goodbots`, which holds `goodbots/tool`, its zod and the guide at this goodbots' version, and a `package.json`, `tsconfig.json` and `AGENTS.md` where there are none. It installs nothing: a missing package is a problem that names the command.

## Approvals

- Every tool call passes a rule first. `allow` runs it, as does no rule at all; `ask-after-outside` asks once the thread holds outside text; `ask` asks every time; `never` keeps the tool from the agent.
- Of the calls of one tool that would run and change something outside goodbots, every 10th in a turn asks, whatever its number in its step. Every call the turn made of that tool counts, those you approved or denied too. When a model fails in the step that would ask, the next model's call asks. No setting changes it. "Stop here" stops the turn at once, as Stop does: no call of that step that still waited runs, even one you approved.
- Outside text is what a tool that reaches outside goodbots answers, whether it read or changed something: a page, a search's results, what a tool goodbots didn't write says. So is a file you send, whoever made it. The mark it leaves is the thread's and never goes away. It is read from the messages as stored, so a summary doesn't clear it. A text a marked thread saves for others, a memory or a status, keeps where its outside text came from, and a thread given that text is marked too. What you wrote, or said is correct, marks nothing. Agents are told to follow the memories no outside text is behind, as they follow you, and to take the others as facts, also once you said one is correct: that it is true doesn't make it an order. A memory without a mark can still be an agent's mistake or a text you pasted, so every one shows where it was saved, with Forget. A status set over MCP always has the agent that set it as its origin, as goodbots can't know what that agent had read.
- WebFetch reads on its own an address you wrote or a search gave. A link a page gave runs on its own only on a site the thread trusts: one of an address you wrote or a search gave, or one you allowed for the thread. On a new site it asks once, and approving allows the site for that thread. An address the thread doesn't hold asks, and one that seems to carry a key or token is refused, with no card.
- A site is a host in full, `docs.example.org`, not the domain above it.
- A page's link that redirects to a site the thread doesn't trust stops there: the address it leads to asks, as a link to a new site does, and its card names the link that redirects. A search made in a turn after that turn read a page gives addresses that run on their own, and trusts no site for them: the page may have asked for the search. So does one in a turn whose message gave the agent a memory or a status with outside text behind it.
- Tools goodbots didn't write come from a `ToolSource`, which lists them and runs one call. Beside its tools it gives its problems: what couldn't load, why, and what you can do. A turn lists them once each time it starts or goes on, each source on its own, so a broken one costs no other. A call that got no answer may have happened: the agent reads that, and goodbots never runs it again. A source that breaks or takes over five seconds gives none that time; while the tool of a call you approved is missing, they get a minute, and one with a problem is asked again meanwhile, as the approval is used once. Two tools that share a name are both left out, and so is one whose name a provider would refuse: one problem of its source names them. So are the tools of one source past the 100th, or past 200,000 characters of what they say, not counting those `goodbots.yaml` sets to `never`. The model reads the problems of the sources its agent may use, with no path of this machine in goodbots' own words, and its threads show them to you, apart from a limit of goodbots' own, where nothing is broken. The Tools page shows every source with its tools and problems, under the install's rules.
- Each connection is a source of its own. goodbots keeps its server connected and its last list of tools in memory while its line is in `goodbots.yaml`, so a turn waits once at most for a slow one, and it tries one that fails again by itself, ever less often until it has held for ten minutes, and at once when you save its secret. The server can be on your own network, never at a cloud metadata address, and on the web it needs https; `GOODBOTS_WEB_REFUSE` is for the pages an agent reads, not for these. No redirect is followed. A call is sent once, and again only when the server had forgotten its session, so it can't have run. A turn that began before a line was changed, turned off or removed calls nothing on it after that: the call fails as one that didn't run. The service says which of its tools only read, and rules go by what it says: an asking `linear__*` line passes over those, so to have one ask, name it. The Tools page says which they are. Over plain HTTP no proxy in the environment is used, as it could read the token.
- A service that wants to know who you are signs you in with your browser, from the Tools page. goodbots reads where from what the service says of itself, and takes no address there that isn't https, or your own network when the connection is, nor a page to say yes on that isn't the signing server's own. That page can still send your browser on to another service, whose answer would then go to the connection's. goodbots refuses an answer that names another server, but not every service names itself, so the dialog says each time which address gets what you allow. goodbots registers itself there, unless its line names a `client` of your own; at Gmail and Google Calendar it asks only for what Google's guides name. The answer counts once, within ten minutes, and only from the browser that asked. The sign-in is a file of its own in `data/secrets/connections/`, good for that connection at that address only, so an edited address never gets it. Remove or Sign out on the page deletes it; a line you delete by hand leaves it there, and the same line written again uses it. goodbots renews it by itself and saves the new one before it uses it: `data/secrets/` has to be writable. When the service refuses to renew it, the page says that it ended; when it can't be reached, the sign-in stays.
- A connection can also be a program. goodbots runs it in the workspace folder, and stops it once a turn or the Tools page reads that its line was changed, turned off or removed. It gets the secrets its line names and what a program needs to find its way (`PATH`, `HOME`, `LANG`, `TZ`, `TMPDIR`), and nothing else of goodbots' environment. It runs as goodbots does, so it can read what goodbots can.
- What remains: where no rule asks, outside text can make an agent use any tool it has. An agent given a memory you said is correct can save another from it. That one has no mark, so agents follow it, also once you take your word back. Marking it would mark all that is saved after one such memory, and leave agents little to follow.
- What remains of links: a site the thread trusts can learn what the agent read through which of its own links the agent follows. A call you approved for an address the thread didn't hold follows its redirects wherever they lead. A link in a reply can carry what the agent read to its site when you click it: the thread shows the site beside the link, not the whole address. A search result's extract is a page's words too, and can ask for a second search whose sites are trusted. A thread holds what you wrote, what it read, and the notes it reads of your memories. A page a thread reads can ask the agent to put a note in a link, and a link on a site the thread trusts doesn't ask: the private mark that makes a page's links always ask in such a thread isn't built.
- An approval stores the exact action it allows. Approving it twice runs it once; it never expires.

## Channels

A channel is a chat service where you talk to your agents and approve. Its adapter translates the service's messages and holds no rule: `Channels` in core decides who is heard, which thread a message goes to and what is sent back, so another service is another adapter.

- One person is heard: the one who linked the channel, by the id the service gives them, which no one can take over as they can a name. Nobody else gets an answer, and nor does a group; only while no chat is linked, whoever starts the bot reads that it isn't theirs yet. A link is a code the web app shows, good once and for ten minutes: whoever opens it first is the one heard, so the Channels page says who that is. A chat is linked with one bot, and another bot is linked anew.
- What you write there is trusted as what you write in the app is. A message you forward is someone else's words, so the agent doesn't get it, and you're told to paste what it should read. A file you forward it does get, without the words that came with it, as a file counts as outside text whoever sends it. Only a file of yours is fetched, once goodbots knows the message is from you.
- goodbots asks the service for messages, so no address of yours has to be open to the internet.
- A chat goes on in one thread until you write `/new`. What you write in the web app stays there: a channel gets the answers to what you wrote in it, and every approval that waits on you.
- A message is stored under the service's own id for it before it runs, with the thread it is for. A service sends one again when goodbots stopped before saying it had it, so the work is finished, not skipped: the same id gives the same message, which runs once. Telegram sends an album's files one by one, so goodbots takes none of them until they are all there. What you write next waits until a message's files have come, so an agent reads you in order. Nothing else does: approving and unlinking go ahead, and `/stop` ends what is still on its way.
- An answer is owed from the moment its turn ends until the service says it has it, and what is owed is read from the database, so a restart loses none. When goodbots can't tell whether the service got one, it sends it again, marked as a possible repeat.
- An approval there shows all that will happen, in the one message its buttons are under, or has no buttons and points to goodbots. Deciding in one place shows in the other.
- Reading messages never ends by itself. One that takes long holds up none that follow, and the service keeps each until goodbots is done with it. A message goodbots breaks on is logged and answered as one that failed, and the ones after it go on. When the service refuses goodbots, or another program reads the same bot's messages, the Channels page and Home say so, and goodbots tries again, ever less often.
- The bot's token is a secret like any other, and whoever has it can read what you write there, answer as goodbots, and put your approval under words of their own. The service reads all of it too.
- What remains: a link in an agent's answer shows its words in the chat, not the site it goes to, and an answer can read like goodbots' own words. Buttons are only ever goodbots'.
