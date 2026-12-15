# Nest

Nest is the best open-source app for running many coding agents at once. Start a chat on one task, then another and another: each agent works on its own, and any chat can take its own git worktree, so several can change the same project side by side without getting in each other's way. You watch them all in one window, and whatever needs you (a question, a permission, work to review) waits in one list, so you can move between them instead of waiting on any one. Pixies, agents you keep, take on jobs of their own, and Autopilot keeps a chat going while you're away.

The agents are the real ones (Claude Code, Codex, a few others, or a model on your own computer), running on your own plan and your own setup: your CLAUDE.md, skills, plugins, MCP servers and hooks all load as they do in the terminal. It runs on your machine, with a Mac app, a Linux app and a phone app.

<p align="center">
  <img src="docs/images/workspace.png" alt="Four chats running side by side in Nest" width="860">
</p>

## Install

On a Mac with Apple silicon and macOS 15 or later, [download Nest](https://github.com/yiorgospapadopoulos/nest/releases/latest/download/Nest-macos-arm64.zip), drag it into Applications, open it and press Set up Nest. It sets up the background service and opens the guide below, with no terminal.

Or, on a Mac or on x86_64 or arm64 Linux with Ubuntu 22.04 or later, paste this in a terminal:

```sh
curl -fsSL https://nestcode.app/install | sh
```

It needs no developer tools. Ubuntu doesn't come with `curl`, so on Linux run `sudo apt install curl` first if the line says `curl` is not found. It downloads Nest, checks the release's signature and every file against its sha256, starts the background service and opens the app. A first install takes the newest Claude Code and Codex from PyPI instead of the release's own, keeping them only once they pass a quick test, so Nest starts up to date. You can run the same line again at any time to repair an install; it keeps your chats.

Nest goes in `/Applications` on a Mac (run it from an administrator account) and in your app menu on Linux, with no `sudo`. It changes no shell files: if `~/.local/bin` is not on your `PATH`, the script prints the line to add. When the background service is down, Nest first starts it again itself, and only shows this line if that fails. It refuses to run over a Nest that runs from a source checkout.

On Linux Nest needs a systemd user session and the Secret Service, which Ubuntu has. Without them the script says what is missing and stops.

The downloaded Mac app is signed and notarized by Apple, so it opens like any other app. Set up Nest runs the same installer as the line above, from inside the app, so it checks the same signature, gets the same newest engines and keeps the same data. Opened from Downloads or a disk image, the app first asks you to move it to Applications. If setup fails, it says why and offers Try again and the line above. The download link always gives the newest release.

## First run

The app opens on a short guide. Each step says whether it is done, and you can skip any of them but the first and the last. Afterwards, Settings > About Nest > Check setup shows every step and what is still missing.

1. **Engine.** Sign in to Claude Code or Codex with your own plan, or add a local model. Nest needs one engine to work. Claude Code signs in with its own login, which Nest opens in a terminal; it opens the sign-in page in your browser.
2. **git.** On a Mac, Install opens Apple's installer for the command line tools.
3. **GitHub.** Sign in with the `gh` tool, for pull requests and issues.
4. **Background service.** Nest's own server on this computer, which the installer already started.
5. **Tailscale and phone.** See [Phone](#phone) below.
6. **Notifications** and **Dictation.** macOS asks for each. On Linux the **Secret Service** step takes Dictation's place.
7. **First chat.** Add a project folder and send one message to check it all works.

## A tour

### Start a chat

Each project opens on its start screen. Write what you want in the box at the bottom and send it. The row under the box sets how the chat runs: **+** adds files or pictures, the mic dictates, the infinity button turns on Autopilot, and **Work on main** says where the chat works. The line on the right shows what the chat runs on and opens one panel for all of it: the model, how hard it thinks, how much it may do without asking (Ask, Accept edits, Bypass and the others Claude Code has), whether its commands run in a sandbox, and how full its context is.

<p align="center">
  <img src="docs/images/start.png" alt="The start screen of a project" width="860">
</p>

### Your chats and what needs you

The left bar lists the project's chats, newest activity first, with a coloured dot for each one's state; finished ones fold into Archived. The right panel has two parts. **Needs you** collects everything waiting for you, such as a question, a permission or work to review, and you can answer each one in place. **Goals** shows each working chat's plan as a checklist that ticks off as it goes. Both bars fold away when you want the room.

<p align="center">
  <img src="docs/images/start-panels.png" alt="The start screen with both side panels open" width="860">
</p>

### Several chats at once

Open up to four chats side by side, each in its own pane, or up to nine with the 3×3 grid in Settings > Appearance, and drag a pane to split the space another way. Every pane shows what its agent is doing live: what it thought about, which files it read, what it ran, and how long it has been working. The usage meter at the top right shows how much of your plan's 5-hour and weekly limits is used.

A chat can also run chats of its own: ask it to split a plan into parts and it proposes a chat for each, in its own worktree. Nothing starts until you press Start on its card. It wakes up each time one of them finishes, and they sit under it in the sidebar, where you open any of them like any other chat.

To ask something without disturbing the work, open a **side chat** from the top of a Claude or Antigravity chat. It knows the conversation so far, can only read the chat's folder, and stays out of the chat until you press Bring to chat.

<p align="center">
  <img src="docs/images/workspace.png" alt="Four chats running side by side" width="860">
</p>

### Pixies

Pixies are agents you set up once and keep. Each has a name, a pixel-art mascot and colour, its own model and permissions, standing instructions (its soul) and a memory that grows as it works. Type `@` in any chat to hand part of the work to one, or put several in a team with a leader who shares out the work. A pixie's details also hold its habits, jobs it runs on a schedule or when something happens, such as a chat failing.

<p align="center">
  <img src="docs/images/pixies.png" alt="The list of pixies" width="320">
  <img src="docs/images/pixie-details.png" alt="A pixie's details" width="320">
</p>

To start with, here are some pixies worth having. Add any of them from **New pixie** in the Pixies tab; [Recommended pixies](docs/recommended-pixies.md) shows each one's soul and settings.

| Pixie | Its one job |
|---|---|
| `@designer` | Makes 2 to 4 design options to choose from, as one artifact |
| `@reviewer` | Reviews a change it did not build and says if it is safe to accept |
| `@checker` | Tries to break what was just built before you rely on it |
| `@tester` | Opens what was just built and tells you what to try |
| `@closer` | Merges a finished worktree's job back and cleans up |
| `@shipper` | Puts what is merged live, backing up first |
| `@janitor` | Removes worktrees and branches it can prove are finished |
| `@security-audit` | Runs a full security audit of a project when you ask, with Cloudflare's open security-audit skill |

### Artifacts

When an agent makes a report, a plan, slides, a mockup or a chart, Nest keeps it as an artifact instead of a long message or a file left in your repo. Artifacts open in the app, keep every version, and can be interactive pages. The Artifacts view lists them by chat or for the whole project.

<p align="center">
  <img src="docs/images/artifacts.png" alt="An artifact open in Nest" width="860">
</p>

### Worktrees

A chat can work in the project folder or in its own git worktree, a separate folder on its own branch. Then several chats can change the same project at the same time without getting in each other's way. The branch shows in colour under the chat's name in the sidebar and next to its name at the top of the chat. Ask a chat to make a new worktree or delete its own and it does.

Chats that share the project folder are kept apart too: each review holds only the files its own chat changed. A file two of them edited waits until you pick which chat commits it, and a rewind that would undo someone else's edit asks you first.

<p align="center">
  <img src="docs/images/worktree-chat.png" alt="A chat working in its own worktree" width="860">
</p>

### The branch map

Click the branch next to the project's name to open the branch map. It draws every branch of the project as a tree from `main`, nests a branch under the one it came from, and marks the ones with a worktree. Pick a branch or worktree there and new chats start on it. **Find a branch** narrows a long list.

<p align="center">
  <img src="docs/images/branch-map.png" alt="The branch map" width="320">
</p>

### Reviews and pull requests

When a turn changes files, a bar above the message box shows what changed. **Review** opens the diff. **Approve** commits it, and for a worktree chat also pushes the branch and opens a pull request. Nest then follows the pull request's checks: if they fail, it can send the failing log to the chat; when they pass, it offers the merge. You can also have it merge by itself once the checks pass, start a chat on top of another chat's branch for a stacked pull request, and ask an agent for a review guide: what changed, where to look and the risks.

### The board

The board shows every chat of the project as a card, in columns by where it stands: running, waiting on you, ready for review and done. Click a card to open its chat. It sits next to Workspace and Artifacts at the bottom of the window.

<p align="center">
  <img src="docs/images/board.png" alt="The board view" width="860">
</p>

### Autopilot

Turn on Autopilot with the infinity button and the chat keeps working while you're away. Nest answers its questions with the option the agent recommends, approves its plans, and nudges it on when it stops early. A bar above the message box shows the step it is on and how long is left. The menu sets when it stops: when the task is done, or after a time you pick, and optionally at a weekly usage cap. When it ends, the chat shows what was decided while you were gone.

<p align="center">
  <img src="docs/images/autopilot-bar.png" alt="A chat on Autopilot" width="640">
</p>

<p align="center">
  <img src="docs/images/autopilot-menu.png" alt="The Autopilot menu" width="640">
</p>

### The island

While Nest runs, a strip around the MacBook's notch shows your pixies at work: the ones working on the left, the ones that finished or need you on the right. Hover over it to see the list, with what each pixie is doing now, and click one to open its chat.

<p align="center">
  <img src="docs/images/island.png" alt="Pixies at work around the notch" width="860">
</p>

### Also in Nest

- **More engines.** Besides Claude Code and Codex, chats can run on OpenCode, Gemini CLI, Cursor (your own install of its CLI), Copilot CLI, Antigravity, Grok Build or a model on your own computer (LM Studio, Ollama and others), all from one model menu. See [Local models](docs/using-nest.md#local-models) and [Other engines](docs/using-nest.md#other-engines-agent-client-protocol).
- **Several accounts.** Sign in more than one plan per engine and switch which one chats use. See [Accounts](docs/using-nest.md#settings-storage-pixies-and-accounts).
- **Your terminal chats.** Chats you started in Claude Code or Codex outside Nest show up too, and **Continue in Nest** picks one up. See [Chats from Claude Code and Codex](docs/using-nest.md#chats-from-claude-code-and-codex).
- **Terminal agents and the `nest` command.** Let Claude Code, Codex or your shell list, read, message and start Nest chats, at the level you give each. See [Terminal agents](docs/using-nest.md#terminal-agents-and-the-nest-command).
- **GitHub issues.** The start screen lists the project's open issues; click one to start a chat on it. See [GitHub issues](docs/using-nest.md#github-issues-and-review-comments).
- **GitHub triggers.** A new issue, a review or a failing CI run can start a chat or a pixie's habit by itself. See [GitHub triggers](docs/using-nest.md#github-triggers).
- **Terminals, browsers and dev servers.** Open a terminal or a browser as a pane, and run the project's dev server per chat, each worktree on its own ports. See [Terminal and browser panes](docs/using-nest.md#terminal-and-browser-panes) and [Dev servers](docs/using-nest.md#dev-servers).
- **Usage limits.** When you hit your plan's limit, a chat pauses and carries on by itself once the limit resets. See [What the agent is doing](docs/using-nest.md#what-the-agent-is-doing).
- **Restarts.** A chat cut off by an update, a crash or a restart carries on by itself, and the computer stays awake while chats work. See [What the agent is doing](docs/using-nest.md#what-the-agent-is-doing).
- **Sandbox.** On Claude, pixies, Autopilot and other chats working alone run their commands in Claude Code's own sandbox, where they can write only inside the chat's folder. Turn it on for every chat, or off, in Settings > Permissions. See [Models, account and agent defaults](docs/using-nest.md#models-account-and-agent-defaults).
- **Files in chats.** Send PDFs, text files and videos up to 500 MB, and open them, or a file the agent names in its reply, in a viewer inside Nest. Files, folders and web addresses a reply names are links. Replies show pictures, tables and math. See [Files and messages](docs/using-nest.md#files-and-messages).
- **Computer use.** A chat can see and use your Mac apps, the iOS Simulator, an Android emulator and a browser it shares with you, in the background. It asks you once before it uses each app. See [Computer use](docs/using-nest.md#computer-use).
- **Search.** Find any chat by what was said in it. See [Search](docs/using-nest.md#search).
- **Linux and another machine.** A Linux app that works like the Mac app, and a Mac app that can drive Nest on another computer of yours. See [Linux desktop app](docs/using-nest.md#linux-desktop-app) and [A daemon on another machine](docs/using-nest.md#a-daemon-on-another-machine).

Everything else, feature by feature, is in [Using Nest](docs/using-nest.md).

## Phone

The phone app is a web app served by Nest on your computer. It reaches it through [Tailscale](https://tailscale.com), a free private network between your own devices, never the public internet.

1. Install Tailscale on the computer and the phone and sign in to the same account on both.
2. In the guide's Tailscale step, press **Share with my devices**.
3. The guide shows an address and a one-time code (later: Settings > Devices > Pair a device). Open the address in the phone's browser (Safari on an iPhone) and enter the code.
4. Add it to the home screen (on an iPhone: in Safari, Share > Add to Home Screen). Open Nest from the home screen and turn on Settings > Notifications there to get push notifications.

Every device can be revoked in Settings > Devices.

## What Nest asks for and why

| Permission | Why |
|---|---|
| Keychain (Secret Service on Linux) | Device tokens and the keys you give Nest are kept there and nowhere else. The app gets its own token from the background service, so it never asks for your Keychain password. |
| Notifications | To tell you when a chat needs you, has work to review or finishes. |
| Microphone and speech recognition | Only for Dictation, while you dictate a message. Speech is turned into text on the Mac. |
| Microphone on the phone and Linux | Only while you dictate a message. The recording goes to Nest on your own computer, is turned into text there and deleted. |
| Accessibility (optional) | Lets the pixie strip around the notch see where the menu bar is free, so it can grow into that space. |
| Accessibility for Nest Computer, Screen Recording for Nest (optional) | Only if you turn on computer use: the small helper inside Nest.app reads and uses the windows of apps a chat is allowed to use, and takes their screenshots, which macOS allows through Nest's Screen Recording. |
| Tailscale sharing | Share with my devices makes Nest reachable at your private tailnet address, so the phone can open it. `tailscale serve --https=443 off` stops it. |

## Privacy

Nest sends nothing home. Your chats, settings and files stay on your computer. Nest talks to the engines you sign in to and to GitHub, as you, through your own logins, and, when an app opens, to GitHub, PyPI and npm to look for updates. Engines and their updates are downloaded from PyPI, npm, Google's download server for Antigravity, and Anthropic's installer if you install Claude Code from Nest. Voice input downloads its speech engine from PyPI and its model from Hugging Face, once, when you set it up. Artifact pages load script libraries from public CDNs (jsDelivr and cdnjs, and, for a page an agent wrote, also unpkg, the Tailwind and jQuery CDNs and Google Fonts). Push notifications reach the iPhone through Apple's push service, and through the ntfy server you set if you turn ntfy on. It never reads or keeps your passwords, and there is no Nest account or server. A picture an agent puts in a reply by its web address loads only when you click Show picture, since its address could carry what the agent read to that site.

## Updates

When a new Nest is out, the app downloads it in the background, checks it runs, and only then shows the Relaunch to update button, floating at the bottom of the left bar. Its arrow lists what is new; Not now there hides it until you next open Nest. Relaunch to update installs it together with any engine updates, after a backup of the database in `backups-update/`, and permissions stay. While it updates, the app says so. If the new version does not start, Nest goes back to the old one and the old database by itself, within seconds when it keeps crashing and after 2 minutes when it hangs, and tells you. The same happens if it keeps crashing in its first 5 minutes (a restart from Settings or for an engine update is not a crash); the database then goes back to before the update too, so what was done since is lost. Undo update in Settings > About Nest goes back one version, unless the update changed the database, and is watched the same way. Updates start from the Mac and Linux apps; the iPhone app follows the computer. After an update, each device shows the new version's release notes once: over the window on the Mac and Linux, and as a card above the chats on the iPhone. Settings > About Nest keeps the notes of every version.

Running the install line again repairs an install. It first backs up the database to `backups-update/` in Nest's data folder and says where. It will not put an older Nest over a newer one, since the older one may not read your data; to do it anyway, put `NEST_ALLOW_DOWNGRADE=1` in front of `sh`.

## Something's wrong

`nest doctor` says in plain words what is wrong and how to fix it, and it works with the background service down. Settings > About Nest > Check setup shows the same checks. `nest doctor --report`, or Settings > About Nest > Report a bug, writes a file to `reports/` in Nest's data folder with versions, check results and the end of the log, with tokens, keys, URL credentials, emails, pairing codes, repository addresses, project paths and quoted text in errors removed, and without what the agents' engines wrote to their own error output. Nest sends it nowhere itself: read it, then Report on GitHub opens a new issue and shows the file, for you to attach it (or paste the report after Copy) and send.

## Uninstall

Settings > About Nest > Uninstall Nest, or `nest uninstall` in a terminal, stops the service and removes the app, the `nest` command and Nest's programs. It keeps your chats, settings and secrets, says where they are, and installing again brings them back. Choose to delete them too in the app, or run `nest uninstall --delete-data`. It leaves `tailscale serve` alone and tells you how to stop it.

## Contributing

Bug reports are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Working on Nest itself is described in [Working on Nest](docs/development.md).

## License

[MIT](LICENSE)
