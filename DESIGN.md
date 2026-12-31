# Design

goodbots is where you work with your agents. You come for two things, and each screen is good at both:

- **Decide:** see what needs you, understand it, answer it. It takes seconds.
- **Work:** start a thread, think with an agent, hand over a project, read what came back. It can take the afternoon.

What needs you is always in sight and never gets in the way of the work.

The colours, type and radii live in [`packages/ui/src/theme.css`](packages/ui/src/theme.css). The website draws the app as pictures (`apps/website/src/pictures/`): when a screen they show changes, change them too.

The logo lives in [`packages/ui/src/brand`](packages/ui/src/brand): the mark, for a square place such as a browser tab, and the wordmark, for everywhere else. These SVGs are the only drawings; make a PNG from them, never by hand. The wordmark's letters take the text's colour. A pixel of the art is one unit, so draw either at a whole multiple of its own size. Each has a Christmas edition, which the website and the app wear from 1 December to 6 January. The website's brand page offers them all as files.

## Agents you can trust

1. **An approval shows exactly what will happen.** Without expanding: the action in words, who it reaches, everything that leaves, who asks, and the rule that made it ask. A message looks the way its reader will see it. The raw call is one click away, and a field the preview can't show is listed, never dropped. What it replaces stands in grey right above what it becomes; the lines an agent replaces in its instructions stand under the new ones, as Replace. A row in a list never cuts what it approves: it shows the action, who asks, every field and what a new status replaces, each on a line of its own. A row that leaves anything out only opens the approval, and so does one that asks for a reason you must read first: a warning, or a yes that allows more than the call. It says Review at its right, or on a phone has only an arrow, so a button there always approves. Why any other row asks is one click away.
2. **Ask rarely.** Identical requests are one decision that lists every item. A tool asks only where your rule says so, for a page on a new site, and at every 10th change it makes with one tool in a turn.
3. **Undo where it happened.** An inside change leaves a line in place that names it, with Undo, and is still there after a reload. A setting you changed yourself keeps its Undo only until you leave the page: it stays in sight to change back, and an agent's Versions hold it. Deleting for good is a separate action that confirms.
4. **A run is always in one state, in words:** working, waiting on you, done, failed or stopped. Working names the step ("Reading the flights sheet"), not "thinking". Stop is on screen the whole time.
5. **Everything an agent did says who, when and why,** and links to its thread and project. Under a project's status stand the answer of yours that whoever wrote it couldn't know of, and how many threads finished since. The status is grey until the agent you answered ends its turn by itself, as it may still write another; goodbots can't tell when one it doesn't run ends, so your answer to that one leaves it black. Until an agent sets one, a project that isn't new any more has "No status yet."
6. **A thread shows the outcome, with the work folded.** Finished steps fold into one line. What failed or waits stays open. A call of a tool goodbots didn't write opens on its exact name, what it was given and what came back, as plain text. You decide an approval where you read it, without leaving the thread.
   An agent's name comes with its face where it says who: a row, a thread's bar, the box you write to it in. In a sentence the name stands alone. An outside agent has no face, as it chose its own name.
7. **What you need to find again has a page.** Status, approvals, memories and rules never live only in a chat message.

## A place to work

8. **Starting is one step from anywhere.** A key or a click opens a thread, ready to type, already in the project you are looking at. Home has a place to write, not only a list to clear.
9. **Pick up where you left off.** Home and each project show your recent threads and what changed in them since you looked. A half-written message is still there when you return.
10. **The thread is a workspace.** While you write, the conversation has the screen and the rest recedes. The project's status and what the agent made stay one glance away.
11. **Agents work while you do.** Moving between threads never stops one, and a thread that finishes or needs you says so in the sidebar, or on a phone in the bar and on its row, without taking your focus.

## Calm screens

12. **One filled button per screen,** on its main action: the first approval in a thread, or the one you opened; Send once you write. In a list of approvals no button is filled, as none comes before the others. Navigation is the quietest part.
13. **The headline is the state,** not the page's name: "3 things happened today", not "Activity". Settings and More are headed by their names: each is a list of pages, with no one state to say. Home leads with the work: where to write, then a channel that can't reach you, then what needs you, then how often agents went ahead without asking, then what you were doing. A project's Board leads with its status, then who works now, with Stop, and what failed, then what needs you, then its tasks, then what its schedules do next, then its links, then its recent threads. A part with nothing in it isn't there; one you can add to yourself has a quiet line for that in its place. A tab another service sends you back to has no sidebar: the wordmark, the headline, and what happens next in a sentence or two.
14. **Leave it out** unless you decide or act on it here. Detail is one click away. No setting, filter or chart before a real use asks for it.
15. **Space before lines, lines before boxes.** Never a card in a card. If removing a border changes nothing, remove it.
    In a thread, messages and finished steps have no box. What you can answer or take back sits in a bordered one, with a line on top that says what it is: an approval, what the agent remembered.
    What needs you, on Home, a project and its own page, shares one pale blue box: a line between two rows, never a box around one. Oldest first, three on Home and a project, then "Show all 5".
    A project's Board is the one page of parts to look over, so each has a white card: a heading inside it, and lines between its rows. Its tasks in columns are three cards side by side, never cards in one.
    In a list, what outside text may be behind stands in amber in its place, newest first like the rest. A project's threads that need you come first. A row you pressed keeps its place until you leave the page, so nothing slides under the pointer.
    One bar stays at the top of every page: where you are at the left, as a path to the pages above it, a project's tabs in the middle, a thread's agent at the right, which opens what it does next, can use, remembers and thinks with. Where there is room, that stands beside the thread until you close it; it is only for looking, and each part opens the page where you change it. No line parts it from the page, nor the sidebar's list from what stands around it: what scrolls fades out there. On a phone a project's tabs have a row of their own, and only New thread and a page under another one have the bar.
    A phone has no sidebar. Four places and the button that starts a thread stay at the foot of the screen, by your thumb: Home, Needs you with its count, New thread, Projects, More. That button is grey, as blue waits on you. A page with a box to write in at its foot gives the box that room and has only the way back, which opens the page you came from and counts what needs you elsewhere.
    Settings holds what you set up once: General, for your time zone and the theme, then Model, Tools, Channels and Devices. They are a list beside the page you are on, which more can join. Where there is no room beside, the list is a page of its own, and says how each one stands.
16. **Dense to scan, open to read.** A list is one-line rows of one height, with aligned columns and `tabular-nums`. Only an approval takes more lines or wraps: the action, then who asks and how long ago, then what it reaches, with its button at the right. A project in the list of them has its status on a second line, cut to one. Prose stays under 75 characters a line.
    A list is `Rows`: a line between rows, each 40 px high or more, 44 on a phone. Memories, links and approvals draw their own. A row that opens something is `RowLink`, pressed anywhere. What most readings can do without is a `Fold`: its words, then a caret that turns as it opens.
    A page is 700 px wide. A project is one place: its tabs are 1024 px wide, share one left edge, and keep the box to write in at the foot of the screen, one line high, so going from one to another moves neither. That box starts a thread in the project, so it offers no other.
    A connection's row says one thing at its right: how many tools it gives, "Off", or the button it waits for. What is wrong is one sentence under it, always in sight, and what a button says isn't said again.
    It opens on its tools, ten at first, and then what you can do about it. It keeps its place whatever happens to it, and the headline counts: "2 connections need you".
    What an agent can use is one line for each thing its tools touch, and for each connection, which says how they stand: "32 tools, 2 ask first". It opens on its tools, those you set apart first; the others keep their rule quiet until you point at it. A long list is ten at first, with a box to find in it. A connection has one rule for all its tools on its line.
17. **Weight and colour before size.** Two weights, two text colours, and at most three sizes besides the title. On a project's Board: 16 px for a card's heading, 14 for a row, 12 for what stands beside it. What an agent wrote is 17 px serif, a dialog's title 24, a page's 30; nothing in between.
18. **Three voices.** Geist is the interface. Newsreader is the headline and what an agent or a person wrote. Geist Mono is files, commands and exact calls, never a label.
19. **Colour is a signal.** Blue waits on you, green is working or done, red failed or destroys, amber may have outside text behind it (it says where from, and opens to why it matters). Everything else is neutral, except a service's logo, and a word or icon always says it too.

## Fast and reachable

20. **Every press shows something within 100 ms.** Past one second, say what is happening. Past ten, show the step and the time. What you can undo shows at once; what leaves goodbots says "Sent" only once it is. A button at work keeps its label and shows a spinner over it; where a wait is long or has no button, words beside a spinner say what is happening. Neither shows for a fast answer.
    While goodbots can't be reached, a page with something to answer says so and that it may be out of date, and takes no answer. It goes on by itself once goodbots is back.
21. **All of it works from the keyboard,** with visible focus and the shortcut beside the action. Enter sends what you write, and Shift and Enter make a new line; on a touch keyboard, Enter is a new line. Enter on an approval's row opens it. Only its button approves, and never by a held key.
22. **Motion explains a change or isn't there.** None on keyboard actions, navigation or lists. Otherwise ease-out, 200 ms, 300 ms for a dialog, and reduced motion is respected.
23. **You can decide an approval on a phone,** one-handed, with all of it readable. What you press or write in is 44 px there: `app.css` says it once, for the shared buttons and fields; a link that stands alone says it itself, below the same 768 px. WCAG 2.2 AA everywhere.

## Words

Sentence case and the vision's nouns. A button names its result, and the result repeats the verb: "Send to Tomi", then "Sent". An empty screen says what goes here. A page with nothing to list is its headline and that sentence, in the middle, with no picture (`EmptyScreen`), or at the left on a project's tabs; only one where nothing comes until you start it, such as Agents, has a button. A part of a page has only words, or isn't there. An error says what happened, what was kept and what to do. It stands beside what you pressed or wrote (`Failure`), and goes once goodbots is back if all it said was that it wasn't.

| Say                    | For                                                  |
| ---------------------- | ---------------------------------------------------- |
| Needs you              | the list of everything waiting on you, and its count |
| Don't send, Don't run  | declining an approval: the action's own verb         |
| Approved, Declined     | what you decided, in the app and in a channel        |
| Keep going, Stop here  | answering the 10th change with one tool in a turn    |
| Undo                   | taking back an inside change                         |
| It’s correct           | your word that a memory or a status is true          |
| Not right?             | telling the agent what is wrong with its status      |
| Forget, Delete forever | hiding a memory, wiping it                           |
| Remove                 | taking a task or a link off a Board, with Undo       |

## Before a screen is done

Look at it on `bun run dev:offline`, with a screenshot of each:

- empty, loading, failed, waiting, one item, a hundred items, one very long title
- light and dark, 1440 and 390 px wide
- once through with only the keyboard

A new pattern goes into `packages/ui` or this file before a second screen uses it.
