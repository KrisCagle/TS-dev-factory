# 🏭 AI Dev Factory

A software factory where Claude agents work your tickets and you run the floor as the PM.

You write or import tickets. A team of four agents (Planner, Coder, Tester, Reviewer) plans, builds, tests and reviews each one in its own branch. You only step in when they need a decision or your sign-off, and you watch it all happen in an animated office.

It's also a daily driver for everything else you hand to Claude: **dispatch Claude Code sessions** into any of your repos, run bigger work through **delivery pipelines** (stories → tickets → shipped, with three validations from you), send tickets to **Scarif** droids, and **talk to it**: hold Right ⌥ and ask what needs you, start a session, or approve what's waiting. All of it lands in one **Needs you** queue.

![The office: agents carry tickets desk to desk while you approve work from the PM office](screenshots/office-dark.png)

```
📥 Ready → 🧭 Planner → ⌨️ Coder → 🧪 Tester → 🔍 Reviewer → 🚦 CI → ✋ You → 🚀 Shipped
                           ↑______________ rework loop ______________|
```

## What's inside

### The agent team

- **Four agents**: Planner, Coder, Tester and Reviewer. Each is a Claude Agent SDK session running in the ticket's own **git worktree** (branch `factory/<key>-<slug>`), never in your checkout. Every role can be turned on or off, and you can edit its prompt, model, tools and turn limit.
- **Rework loop**: failed tests or requested review changes go back to the Coder automatically. When the rework limit is hit, the ticket comes to you.
- **Watchdog** ⏰: an agent that goes quiet (a hung command, a wait that never ends) is restarted with a nudge. You only hear about it if nudging doesn't work.
- **CI-aware merge gate** 🚦: with pull requests, the factory opens the PR first and holds your sign-off until checks are green. Red CI goes back to the Coder, not to you. On approval the PR is merged with squash, merge or rebase.
- **Proof for every acceptance criterion** ✅: the Tester maps each item in the ticket's "Acceptance criteria" checklist to the passing test or screenshot that proves it. Anything without proof is flagged in your sign-off, or sent back to the Coder if you turn on *Require proof*.
- **Coverage gate**: when a project can measure test coverage, a change that lowers it by more than the allowed amount goes back to the Coder. The before → after numbers show in your review.
- **Safety score** 🛡: every sign-off shows a 0–100 confidence score (tests added, criteria proven, CI, change size, sensitive files touched, rework loops) and exactly why, so you know where to look closer.
- **Smoke test and one-click revert** 🧯: after shipping, the factory runs the project's smoke command on the base branch. If it fails, your inbox offers **Revert & redo** (a revert commit or revert PR, plus a redo ticket with the failure attached) or a fix-forward ticket. Any shipped ticket can be reverted from its drawer.
- **House rules** 📐: edit the conventions every agent follows. They're saved in the repo's `CLAUDE.md`, and feedback you keep giving on tickets is suggested as new rules.

### Your job as PM

- **Needs you inbox** ✋: every sign-off, plan approval, escalation and error in one queue. Each item says what we recommend, what settles it, why it's being asked now, and what happens if it waits.
- **Guided review walkthrough**: the Reviewer writes setup steps and 2–6 test cases for each change. You step through them one at a time, with a "You should see…" box and the **Tester's screenshot** for each case, then approve or leave feedback. Your progress is saved as you go.
- **Live preview** ▶: run your app from a ticket's branch copy on its own port and click through the change before you sign off.
- **Code viewer**: a Files tab on every ticket shows the changed files first with added lines highlighted, and has **Open in VS Code** to take over by hand.
- **Ticket writer** ✨: type a rough idea, bug report or Slack thread and the Scoper turns it into a ticket with a clear title, context and acceptance criteria. It asks at most two questions, and you can skip them.
- **Take over in VS Code, then hand it back** 🧑‍💻: pause the agents on a ticket and open its branch copy in your editor. When you click **Hand back**, the Tester and Reviewer check your edits (the Coder only steps in if something fails).
- **Ask a ticket** 💬: an Ask tab on every ticket for questions like "why did you change this file?", "what's left?" or "why was it sent back?". Answers come from its plan, agent log, tests, review and diff (live mode also reads the branch).
- **While you were away** 👋: come back after 20+ minutes and get one summary: what shipped, what's waiting on you, what broke, what started and what it cost. You can also open it from the ⌘K palette.
- **Cost forecasts** 📏: the Planner forecasts size, cost and time for every ticket. Anything forecast over your limit (default $3) asks you first. Forecasts adjust to how past tickets on each project actually went, and the drawer shows forecast against actual.
- **Dependencies and no collisions** ⛓: mark "waits on" between tickets and they run in order. Two tickets that plan to change the same files never code at the same time; the second one waits and says why.
- **Notes and control**: add notes every agent treats as top priority, approve plans before coding (optional), stop a ticket, or pause the whole factory.

### Your daily driver: sessions, pipelines and voice 🎙

- **Sessions** 🧵: Claude Code working in one of your repos on whatever you ask: a fix, an investigation, a refactor, or a skill like `/create-user-stories`. Sessions never wait on you. Questions, decisions, permission requests and finished work go to **Needs you**, and your answers go straight back into the conversation. Every turn ends with a one-line report (RESULT, REVIEW, QUESTION or BLOCKED) shown on the session's card. A session that stops without reporting gets one nudge, and sessions interrupted by a restart can be resumed.
- **Your team's process, loaded, not copied**: sessions and pipeline drafting load the Claude Code plugins you list, such as a team process plugin with story, ticket, PR and review skills. A `factory-assistant` checkout's `process-plugin` is picked up automatically from `~/Documents`, `~/workspace` or `~/code`.
- **Permissions your way**: *Ask me* (every tool call that needs permission becomes an Allow / Always allow / Deny item in your queue), *Edits OK, ask for the rest* (default), or *Never ask*.
- **Delivery pipelines** 🛤: describe a piece of work in your own words. The factory drafts user stories (you validate), breaks them into tickets with acceptance criteria, agent points and dependencies (you validate, and can edit anything first), orders them into waves, and puts them on the board. When every ticket has shipped you walk through the whole thing once. Feedback becomes follow-up tickets; approval closes the pipeline. Tickets can be created in Jira as well.
- **Scarif** 🛰: send a ticket (it needs a Jira key) to a Scarif droid from its drawer, or let pipelines route tickets that fit. They sit in the **On Scarif** column while the factory tracks the job. When a droid waits on a person you get a to-do with the link, and the ticket ships when the job completes. The droids working your jobs show in Sessions and in the Office. Sessions can also use Scarif's tools (read-only unless you allow writes).
- **Jira, deeper**: credentials from settings or `JIRA_SITE` / `JIRA_EMAIL` / `JIRA_API_TOKEN`, your own status names for "started" and "shipped", and issue creation for pipelines.
- **Voice, free** 🎙: hold **Right ⌥** anywhere in the app (or the mic button) and talk; release to send. Listening uses the browser's built-in speech recognition, or a local Whisper command if you'd rather nothing leaves your Mac. Replies are spoken with your Mac's own voices; Esc stops it. The assistant is a dispatcher: it answers in a sentence or two and does things for you (start a session or pipeline, add a ticket, read your queue, approve or send back). In simulated mode it understands the common requests with no model at all.
- **One queue for everything**: Needs you now holds questions and permission requests too. Each item shows where it came from (a ticket, a session, a pipeline or Scarif) with a chip that jumps there, and you can filter by source.

### Running more than one thing

- **Projects** 📁: several repos or clients in one factory. Each has its own ticket prefix (`WING-12`), repo, base branch, shipping rule, preview command and Harvest project. Switch from the top bar, or see them all together.
- **Ticket sources**: a built-in board plus **GitHub Issues, Linear and Jira**. Imported tickets land in Backlog, and progress is sent back as comments and status changes.
- **Shipping**: on approval, merge locally, open a GitHub PR, or leave the branch. Set per project.

### Plugged into your workflow 🔌

- **Claude Code plugin**: run the factory from Claude Code. `/plugin marketplace add KrisCagle/TS-dev-factory`, then `/plugin install factory@ai-dev-factory`, and you get `/factory:status`, `/factory:new <idea>`, `/factory:inbox`, `/factory:approve FAC-12`, `/factory:sendback FAC-12 <note>`, `/factory:ask FAC-12 <question>` and `/factory:standup`.
- **MCP server for any Claude**: the same tools for Claude Desktop and Cowork, so you can say "turn this Slack thread into a factory ticket" or "what's waiting on me?" from any conversation. It has no dependencies; see [Using it from Claude](#using-it-from-claude).
- **Factory plugins**: small JavaScript files in `plugins/` that add an agent role (like the example *Security reviewer*), a quality gate, a ticket source or a room in the Office, or react to events. Four examples are included; see [plugins/README.md](plugins/README.md).
- **Approve from Slack**: sign-offs and decisions arrive in a channel with **Approve & ship**, **Send back…** (asks for your note) and other buttons. It uses Slack's Socket Mode, so it works without a public URL, and you can limit who may approve.
- **Sentry → tickets**: unresolved Sentry issues become Backlog tickets with the stack trace, how many users it hits and acceptance criteria. Import on demand, every 10 minutes, or by webhook. When the fix ships, the Sentry issue is resolved with a comment.

### Staying in the loop

- **Notifications** 🔔: Mac, browser and Slack pings when something needs you, CI fails, an agent is stuck, or a ticket ships or fails. Every channel and event can be switched off, with quiet hours.
- **Standup and weekly report** 📊: shipped, in progress, waiting on you, blocked, agent spend and Harvest hours. Copy as Markdown, post to Slack, or have the standup posted every weekday.
- **Harvest time tracking** ⏱: a timer starts on the ticket's Harvest project when you open something that needs you and stops when you decide. You can also log hours by hand. Today's total sits in the top bar.
- **Time ledger** 🧾: report everything the factory works to [Factory Time Ledger](https://github.com/KrisCagle/factory-time-ledger), which builds per-ticket Harvest drafts you approve and a per-ticket metrics report (human time, agent cost, rework rate). See *Going live*.

### Game on 🏆

Optional, and you can switch any of it off. It rewards shipping *well*, not shipping a lot.

- **XP and levels**: from Intern to Factory Legend. A ship earns more with a high safety score, no rework and every acceptance criterion proven. Answering the inbox quickly earns a little too. A revert costs XP, but reverting fast earns *Owned it*.
- **Achievements**: 16 of them, like *Clean sweep* (no rework), *Show your work* (every criterion proven), *Safe hands* (5 high-confidence ships in a row), *Green machine* (10 first-try CI passes) and *Inbox zero* (before 10am).
- **Daily quests and streaks**: three small goals a day ("Clear the inbox", "Ship a ticket with no rework") and a streak of working days with a ship. Weekends don't break it.
- **Agent trading cards**: click a character in the Office, or open the **Trophy room**, to see each agent's level, tickets shipped, clean-first-time rate, problems caught and spend.
- **Office upgrades**: plants, a trophy shelf with your badges, an espresso bar, a streak sign, an arcade cabinet, an aquarium and a golden rocket unlock as you level up.
- **Launch celebrations**: a rocket and confetti when something ships, plus pop-ups for achievements, quests and level-ups (sound is optional). The weekly report names the week's best ship.

### The Office 🏢

A live, top-down animated office. Each agent is a character that pulls tickets off the Ticket Wall and carries them desk to desk. When review or tests send work back, they meet at the Huddle table. Builds wait in the CI server room, finished work goes to your PM office, and approved work launches from the Ship Dock. Speech bubbles show which tool each agent is running.

- Drag characters around; idle ones stay where you drop them.
- Click a character to rename it or change its outfit, skin, hair and accessory.
- Use **Arrange rooms** to drag whole rooms into your own layout.

### Make it yours

Theme, accent color, density, board columns, card fields, header widgets, grouping and default view. There's a ⌘K command palette and keyboard shortcuts: `n` new ticket, `g` then `i/o/b/r/a/h/t/l/s` to navigate, `/` to filter.

## Screenshots

| Sessions in your repos | Delivery pipeline |
| --- | --- |
| ![A session's live transcript with a permission request from it](screenshots/sessions.png) | ![A pipeline at the tickets gate: editable tickets with points and dependencies](screenshots/pipelines.png) |
| **Needs you, from everywhere** | **Talk to it** |
| ![Permission requests and reviews from sessions, filtered by source](screenshots/needs-you-sources.png) | ![The assistant dock starting a session from a spoken request](screenshots/assistant.png) |

| Needs you inbox | Review walkthrough with screenshots |
| --- | --- |
| ![Sign-off requests with a recommendation and what happens if they wait](screenshots/inbox.png) | ![A walkthrough case with the Tester's screenshot](screenshots/walkthrough.png) |
| **Board across two projects** | **Ticket writer** |
| ![Kanban board with tickets from two projects](screenshots/board-light.png) | ![A rough idea turned into a ticket with acceptance criteria](screenshots/ticket-writer.png) |
| **Code viewer** | **Daily standup** |
| ![Files tab with the changed lines highlighted](screenshots/files.png) | ![Standup report: shipped, in progress, waiting on you](screenshots/reports.png) |
| **House rules** | **Projects** |
| ![Editing CLAUDE.md with suggestions from feedback](screenshots/rules.png) | ![Per-project repo, shipping and preview settings](screenshots/projects.png) |

| Safety score and proof per criterion | Trophy room |
| --- | --- |
| ![A sign-off with its safety score, reasons and proof for each acceptance criterion](screenshots/safety-score.png) | ![Level, quests, highlight of the week and achievements](screenshots/trophy-room.png) |
| **Ask a ticket** | |
| ![Questions about a ticket answered from its record](screenshots/ask-a-ticket.png) | |

| Notifications | Hand-off to the ship dock |
| --- | --- |
| ![Notification channels, events and quiet hours](screenshots/notifications.png) | ![PM carries an approved ticket to the rocket](screenshots/ship-dock-launch.png) |

![Agents passing tickets desk to desk](screenshots/office-handoff-sequence.png)

## Quick start

Requires Node 20+ and git.

```bash
git clone https://github.com/KrisCagle/TS-dev-factory.git
cd TS-dev-factory
npm install
npm run build
npm start                 # → http://localhost:4317
```

The factory starts with **simulated agents**, so you can try the whole flow without an API key or touching any code. Click **Load demo tickets** in the Office and watch the team work.

For development with hot reload: `npm run dev`, then open http://localhost:5173.

**Troubleshooting**

- `EALLOWSCRIPTS` during install: your user `.npmrc` sets `allow-scripts`, which npm rejects for project installs. On macOS/Linux, run `npm run setup` instead: it clears that setting for the install, then builds and starts the app.
- `npm install` fails with 401/E404: your npm may point at a private registry. Run `npm install --registry=https://registry.npmjs.org/`.

## Tests

Everything runs against the simulated agents, so tests are free, fast and don't need an API key.

```bash
npm test              # unit + API tests (~160 tests, about 25 seconds)
npm run test:e2e      # browser tests with Playwright: walkthrough, ship, projects, ticket writer…
npm run test:all      # typecheck + both of the above
```

- **Unit and API tests** (`server/test`) cover the whole pipeline: rework loops, the CI gate, the watchdog, plan approval, escalation, budgets, restarts, inbox briefs, notifications, the ticket writer, settings upgrades, and secrets staying out of every response. The simulated agents run about 100× faster with seeded randomness, and each test can force an outcome (tests fail, reviewer pushes back, an agent hangs, CI goes red).
- **End-to-end tests** (`e2e/`) drive the real UI in Chromium against a throwaway database and fail on any browser console error.
- **GitHub Actions** runs typecheck, unit tests (Node 20 and 22) and the browser tests on every pull request.

To watch a faster demo yourself: `FACTORY_MOCK_SPEED=0.2 npm start` runs the simulated agents 5× faster.

## Going live

1. Authenticate the Claude Agent SDK by setting `ANTHROPIC_API_KEY` in the server's environment (for example `export ANTHROPIC_API_KEY=sk-ant-…` before `npm start`).
2. Open **Settings → Projects** and set the project's **Repository path** (a local git repo) and **Base branch**, then switch the factory mode to **Live**. Add a project for each repo you want the factory to work on.
3. Choose what **Approve** does for each project: merge locally, open a PR (needs the GitHub connector), or leave the branch.
4. Set a **Budget per ticket**. Agents stop and escalate to you when they reach it.
5. **Sessions** (Settings → Sessions): add your team's Claude Code plugin folders (a `factory-assistant/process-plugin` checkout is found on its own) and choose how sessions ask for permission.
6. **Scarif** (optional): install the `scarif` CLI and run `scarif setup` once, then turn Scarif on in Settings. Set each project's GitHub repo (`owner/repo`); Scarif works from Jira tickets.
7. **Local voice** (optional): `brew install whisper-cpp ffmpeg`, download a model such as `ggml-base.en.bin` to `~/models`, and set Settings → Voice → *Local speech-to-text command* to `whisper-cli -m ~/models/ggml-base.en.bin -nt -np -f {file}`. Then pick "Local Whisper" in the assistant's ⚙.

Agents load your repo's `CLAUDE.md`, so put team conventions there. You can edit it from **House rules**.

**Live preview:** set a preview command per project in Settings → Projects. `$PORT` is replaced with a free port (from 5300 up), and the command runs inside the ticket's branch copy, so install dependencies there the way your project needs.

**Notifications:** Mac notifications come from the factory server via `osascript`. For Slack, create an incoming webhook and paste it in Settings → Notifications; the same webhook is used for the daily standup.

Environment variables (all optional): `PORT`, `FACTORY_MODE=live|mock`, `FACTORY_REPO=/path/to/repo`, `FACTORY_DATA=/path/db.json`, `GITHUB_TOKEN`, `LINEAR_API_KEY`, `JIRA_TOKEN`, `HARVEST_TOKEN`, `HARVEST_ACCOUNT_ID`, `SENTRY_TOKEN`, `FACTORY_PLUGINS_DIR`, `FACTORY_MOCK_SPEED` (simulated agents only; 0.1 = 10× faster).

**Time ledger:** run [Factory Time Ledger](https://github.com/KrisCagle/factory-time-ledger) (`bin/dev`, port 3001). In Settings → Time ledger, switch it on, enter the ledger's address and your email, and click **Test**. Or start the factory with `LEDGER_URL=http://localhost:3001 LEDGER_PERSON_EMAIL=you@example.com` (and `LEDGER_TOKEN` if the ledger has `LEDGER_API_TOKEN` set). From then on the factory sends:

- each ticket entering the factory, waiting on you, finishing, failing or being cancelled
- every agent run with its cost: planner, coder, tester, reviewer, plugin agents and watchdog retries, so the ledger's cost matches the ticket's
- your decisions: sending back the final change is a rework loop, and approving it is an approval. Plan reviews go on the ticket's timeline but don't count as rework
- Claude Code session turns, as agent runs on the session's ticket or on a `SESSION-…` key of their own
- heartbeats while you're active in the factory: review time on the ticket you have open, otherwise supervision, which the ledger splits across that day's tickets. Paused when the tab is hidden or you've been idle for 2 minutes

Tickets running on Scarif are skipped, since the ledger reads those from Scarif. Events wait in `.factory/ledger-outbox.json` while the ledger is down and go out when it's back; the ledger ignores repeats. Use the ledger *or* the Harvest timers below, not both, or your time is logged twice.

**Harvest:** create a personal access token at Harvest ID → Developers. In Settings → Harvest, paste the token and your account ID, click **Test & load projects**, and pick a default project and task. Individual tickets can bill to a different project from the ticket drawer.

**CI gate in live mode:** set "When you approve" to *Push branch & open a GitHub PR* and connect GitHub, with a token that has `repo` scope so the factory can read checks and merge.

## Using it from Claude

**Claude Code** (slash commands plus the MCP tools):

```
/plugin marketplace add KrisCagle/TS-dev-factory
/plugin install factory@ai-dev-factory
```

**Claude Desktop** (or any MCP client): add this to `claude_desktop_config.json`, with the path to your clone:

```json
{
  "mcpServers": {
    "ai-dev-factory": {
      "command": "node",
      "args": ["/path/to/ai-dev-factory/integrations/claude-code-plugin/mcp/factory-mcp.mjs"],
      "env": { "FACTORY_URL": "http://localhost:4317" }
    }
  }
}
```

The factory must be running. Tools: `factory_status`, `list_tickets`, `get_ticket`, `draft_ticket`, `create_ticket`, `inbox`, `answer_inbox`, `add_note`, `ask_ticket`, `move_ticket`, `report`, `catch_up`, `pause_factory`.

**Slack app:** at api.slack.com/apps choose *Create New App → From a manifest* and paste [`integrations/slack/manifest.json`](integrations/slack/manifest.json). Install it to your workspace, create an app-level token with `connections:write`, and paste the bot token (`xoxb-…`), app token (`xapp-…`) and channel into **Settings → Approve from Slack**. Invite the bot to the channel.

**Sentry:** in Settings → Ticket sources, add your organization and project slugs and an auth token that can read projects, events and issues (and resolve issues). For instant imports, point a Sentry internal integration's webhook at `http://<your-factory>/api/webhooks/sentry` and paste its client secret as the webhook secret.

## Safety notes

- Sessions run in your **real repo folder**, not a worktree, because they're for the work you'd otherwise do in a terminal. Use *Ask me* permissions when you want to see every command first. *Never ask* runs anything without asking.
- The Scarif token is read from `~/.scarif/cli.json` on the server and never sent to the browser. Scarif tools that change things are hidden from sessions unless you turn on writes.
- Voice: Safari recognizes speech on your Mac. Chrome sends the audio to Google's speech service. Set a local Whisper command (Settings → Voice) to keep audio on your machine.

- Agents run with `acceptEdits` permission mode. They are limited to the tools you allow for each role, and they work inside a separate worktree, never in your checkout.
- The Coder and Tester can run `Bash` by default. Remove it on the Agents page if you'd rather they didn't.
- Factory plugins run inside the factory process with your user's permissions. Only add plugins you wrote or trust; the `examples/` folder isn't loaded until you copy a file out of it.
- Anyone in the Slack channel can press the buttons unless you list approvers in Settings → Approve from Slack.
- State, including connector tokens, is stored in plain JSON at `.factory/db.json`. Keep that file out of version control (it is already in `.gitignore`). Tokens are masked before they reach the browser.
- Local merge runs `git merge --no-ff` in your repo, so keep the base branch checked out and clean. If the merge fails, the ticket moves to Failed and nothing is forced.

## Layout

```
server/src
  index.ts            starts the server (reads env vars)
  app.ts              createFactory(): REST + WebSocket API, serves the built UI
  orchestrator.ts     scheduler + pipeline (plan → code → test → review → CI → gates → ship), watchdog, reconcile
  attention.ts        the PM inbox: decision briefs, sign-off walkthroughs, escalations
  harvest-service.ts  PM time tracking (timers + manual entries)
  scoper.ts           ticket writer (rough idea → ticket with acceptance criteria)
  previews.ts         live preview per ticket
  files.ts            code viewer + open in VS Code
  artifacts.ts        screenshots attached to reviews
  rules.ts            house rules (CLAUDE.md)
  notifier.ts         Mac / browser / Slack notifications
  reports.ts          standup and weekly report
  quality.ts          acceptance-criteria proof, coverage gate, safety score
  game.ts             XP, levels, achievements, quests, streaks, agent cards
  asker.ts            "Ask a ticket" answers
  catchup.ts          "While you were away" summary
  plugins.ts          factory plugin loader (roles, gates, sources, rooms, events)
  slack-app.ts        Approve from Slack (Socket Mode)
  connectors/sentry.ts  Sentry issues → tickets
  sessions.ts         Claude Code sessions in your repos: reports, queue items, permissions, resume
  pipelines.ts        delivery pipelines: stories → tickets → plan → execution → validation
  scarif.ts           Scarif fleet, enqueue, remote tracking, read-only MCP for sessions
  assistant.ts        the voice/typed assistant (dispatcher) + local speech-to-text
  agents/session-runners.ts  live (Agent SDK) and simulated session runners
  agents/runner.ts    Claude Agent SDK runner (structured JSON output for plan/test/review)
  agents/mock.ts      simulated agents for demo mode
  agents/defaults.ts  default role prompts, models, tools
  connectors/         github.ts (issues, PRs, checks) · linear.ts · jira.ts · harvest.ts
  git.ts              worktrees, commits, diff, merge, push
  store.ts            JSON-file store
server/test           unit + API tests (vitest)
plugins/              your factory plugins (examples/ has four to copy)
integrations/
  claude-code-plugin/ Claude Code plugin + zero-dependency MCP server
  slack/manifest.json Slack app manifest
e2e/                  browser tests (Playwright)
web/src
  views/office/       animated office (layout, simulation, sprites)
  views/              Inbox, Board, Sessions, Pipelines, Reports, House rules, Trophy room, Agents, Activity, Settings
  components/         ticket drawer, diff viewer, command palette, assistant dock (voice)
```

## Roadmap

Already shipped: agent pipeline, animated office, Needs you inbox with decision briefs, guided review walkthrough, CI-aware merge gate, watchdog, Harvest time tracking, time ledger reporting, projects, ticket writer, live preview, code viewer, screenshots in reviews, house rules, notifications, standup/weekly reports, test suite and CI, proof per acceptance criterion, coverage gate, safety score, smoke test and revert, gamification, hand-off to VS Code, ask a ticket, catch-up, cost forecasts, dependencies, Claude Code plugin and MCP server, factory plugins, approve from Slack, Sentry tickets, sessions in your repos, delivery pipelines, Scarif, Jira status mapping, and free voice.

**Next up** ⭐

- **Push-to-talk from anywhere**: a small menu-bar helper so Right ⌥ works when the factory tab isn't focused.
- **Session hand-off to the terminal**: open any session in `claude --resume` and bring it back.

- **Spend dashboard**: cost per ticket, agent and project over time, with a daily cap that pauses the factory.
- **Office replay**: scrub back through a ticket's day in the office view.
- **Recordings in reviews**: short Playwright videos next to the screenshots.
- **Plugin agents in the Office**: plugin roles get their own character and desk.

**Platform**

- Swap the JSON store for SQLite/Postgres and add multi-user auth
- Webhooks from GitHub/Linear/Jira instead of manual import
- Run agents in containers for stronger isolation

## License

[MIT](LICENSE) © Kris Cagle
