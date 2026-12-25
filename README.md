# Romulus

**Romulus killed Remus. This should kill your need for Meta Muse.**

Romulus is a free, open-source to-do list app with an AI agent built in, for Windows, macOS, Linux and Android. **[Download it free](https://getromulus.app/)**.

**A to-do list with an agent in it.** Write a task the way you'd tell a person ("find the cheapest flight to Denver the weekend of the 14th", "order the groceries", "apply to these three internships", "draft a reply to the landlord"), hand it to the Agent, and it goes and does it: searches the web, reads pages, fills forms, compares prices, builds the cart, drafts the email. It comes back only when it needs a decision, and it **never buys, sends, submits or books anything until you reply "yes"** to the exact thing it described.

**Bring your own model.** Plug in whatever you already pay for or can run: a Claude or ChatGPT plan, an OpenRouter account (hundreds of models, some free), a Gemini key, the free tiers from Grok, Groq, Cloudflare or NVIDIA, or **your own model on your own hardware** through Ollama. Connect several and the app tries them in your order. Tasks that touch private things (bank, medical, passwords…) only ever go to your local model.

**Your money, without the subscription.** The Finance tab does what people pay Rocket Money, Monarch or Copilot for: every account in one place, recurring bills and subscriptions found automatically (and flagged when one stops), net worth over time, an income statement and balance sheet, receipts pulled from your inbox, live stock prices. The bank connection is read-only and costs about $15 a year; the data sits in an encrypted vault on your computer (and, if you scan a QR code, on your phone behind your fingerprint), not on anyone's server, and no cloud AI can read it.

Plus a Home tab where you message Romulus as a conversation, by typing or by voice, a School list that pulls due dates from course calendars, a Kitchen tab whose pantry fills itself from what the Agent orders, a Health tab that ticks goals off from your phone's health data, a Notes board, an Hours log, Google and Microsoft calendars, and an Android app that stays in sync.

<p align="center"><img src="docs/images/demo.gif" width="800" alt="A one-minute walkthrough: a to-do sent as a message on Home, then Romulus offering the 2-week grocery order on its own, its cart with a picture of each item, an idea added, the yes and the Agent placing the order; instant answers about tomorrow’s calendar and what is in the fridge; then the Calendar tab’s week, the Kitchen pantry and the Finance tab with accounts, net worth and stocks"></p>
<p align="center"><sub>Made-up demo data. <code>npm run demo</code> records this (scripts/demo).</sub></p>

## Install

**Download page:** [getromulus.app](https://getromulus.app/) picks the installer for your platform and shows the current version.

**Not the ROMULUS malware.** A malware platform also called ROMULUS was reported in October 2026. It is a separate operation with no connection to this app. Get Romulus only from getromulus.app or the releases page below.

**Windows:** download `Romulus-Setup-<version>.exe` from the [latest release](https://github.com/jamesbobdev-gif/romulus-releases/releases/latest) and run it. The installer isn't code-signed yet, so Windows warns: **More info → Run anyway**. Installed copies update themselves.

**Linux, macOS and Android:** the `.deb` (Ubuntu, Debian, Mint) or `.AppImage` (other distributions), the `.dmg` and the `.apk` are attached to the same releases. The macOS build is unsigned, so the first open needs **System Settings → Privacy & Security → Open Anyway**.

**From source:** Node 22 or newer, then `npm install` and `npm start`.

<p align="center"><img src="docs/images/welcome.jpg" width="560" alt="The welcome card on first launch"></p>

Then read **[docs/SETUP.md](docs/SETUP.md)**: connecting an AI (every option, with the buttons to press), syncing with your phone, calendars, Finance, and where your keys live.

## What's in the box

<p align="center"><img src="docs/images/home.png" width="400" alt="The Home tab: a to-do sent as a message, and the grocery order Romulus built with a picture of each item, waiting for a yes"></p>
<p align="center"><img src="docs/images/human.png" width="400" alt="The To do tab: a list of to-dos with due dates, times, tags and a weekly repeat"> <img src="docs/images/agent.png" width="400" alt="The Agent tab: tasks waiting, working and needing an answer, one opened to the Agent's question about which Denver flight to book"></p>
<p align="center"><img src="docs/images/kitchen.png" width="400" alt="The Kitchen tab: the pantry, grouped into fridge and cupboard, with a picture of each food and how much is left"> <img src="docs/images/finance.png" width="400" alt="The Finance tab: spending this month, bills coming up, recent transactions and account balances"></p>
<p align="center"><img src="docs/images/health.png" width="400" alt="The Health tab: today's steps, exercise and sleep from the phone, and goals ticked off from them"> <img src="docs/images/notes.png" width="400" alt="The Notes tab: a board of note cards in colored groups"></p>
<p align="center"><img src="docs/images/calendar.png" width="400" alt="The Calendar tab: a week of events from two calendars, with the to-dos due each day"> <img src="docs/images/hours.png" width="400" alt="The Hours tab: the week's school and work hours, a bar per day, and each day's entries"></p>
<p align="center"><img src="docs/images/school.png" width="400" alt="The School tab: assignments with their class and due date"> <img src="docs/images/work.png" width="400" alt="The Work tab: a second list of to-dos with due dates and tags"></p>
<p align="center"><img src="docs/images/group.png" width="400" alt="The Group tab: shared Groceries and House lists showing who added each line, a box to send someone a to-do, and the to-dos sent"></p>
<p align="center"><sub>Made-up demo data. <code>npm run demo:shots</code> takes these (scripts/demo).</sub></p>

| | |
|---|---|
| **Home** | Where the app opens: message Romulus as a conversation, typed or spoken. Each message becomes a to-do of yours or a task for the Agent, and its answer is written out in the thread. On a phone the chat fills the screen. |
| **To do** | Your own to-dos: due dates, times, tags, subtasks, repeats (with a streak for the ones ticked off on time), drag to reorder, search. |
| **Agent** | Tasks the AI does. Live view of what it's doing, its questions, its results, the conversation. A pill on each task picks which AI. |
| **School** | Assignments, with due dates pulled from Blackboard or D2L calendar links; the class is the tag. One still open two days after its deadline comes off the list. |
| **Work** | A second list, synced with the rest. |
| **Calendar · Notes · Hours** | Extra views: the month, a board of note cards, a log of hours per day. |
| **Finance** | A Rocket Money / Monarch replacement: accounts, recurring bills and subscriptions, net worth, statements, receipts from Gmail, live stock prices. Cancel on a subscription or a monthly bill hands it to the Agent, which gets to the last click and waits for your yes. Bank read-only through SimpleFIN. Encrypted twice, locks itself, never on a server; the phone can get its own copy from a QR code, and picks the bank connection up through sync. |
| **Kitchen** | What's in the pantry, the recipes you make and which ones you liked, meal ideas from what's there, and a shopping list. A grocery order the Agent places fills the pantry with each item's picture and size; so does a photo of a receipt or of the shopping. Tap a food dark when it's gone. |
| **Health** | Goals ticked off from your phone's health data (Health Connect on Android, Apple Health on iPhone): "Walk 8,000 steps", "Sleep 7 hours". Today's numbers, and a Food plan of daily calories and macros that the Agent builds grocery orders to meet. The numbers are sealed before they sync and are never shown to an AI. |
| **Group** | On the Group plan: a list you keep with up to four others, and to-dos you send each other. |

**Settings → Tabs** switches off the ones you don't use (a phone can show fewer than the computer); a fresh install starts with Home, To do, Agent and Notes. The look, your other settings and the order of your AIs are the same on every device. **Settings → Backup file** saves every list, note, hour, health total and the pantry to one file you keep, and restores from it by merging, so a restore never loses newer work.

What the Agent can do today: research and writing; shopping on Amazon and Walmart (groceries included) with the cart built and held for your yes, a grocery order adding up to your Food plan and filling the Kitchen pantry once it's placed; any other store through a Link wallet, which hands the Agent's browser a one-time card for the amount you approve in the Link app (the AI never sees the number); flights, tickets and bookings with a seat map you can override; forms and job applications filled from a **Locked** profile only your local model may read; email with any AI you connect, in Gmail or Outlook (it drafts, labels and archives on its own, and sends or trashes after your yes); a phone call to a US business, written up for Google's Gemini, which places the call and waits on hold once you press Send; a study plan written from what the class site says is on the exam; a morning look-ahead over your calendar and inbox; tasks that start on their own when an email arrives, a calendar event is near or a web page changes; goals planned first and then run as a chain of steps; deep research (`#legion`) that your local model splits into pieces so no single cloud AI sees the whole question; steps you've allowed once and for all so it stops asking; memory of what you've said and what worked on each site; routing on auto that weighs the usage left on each cloud AI you've connected; its own headless browser you can watch and take over. When it needs you or finishes, an Android phone gets a notification you can answer in place. With every computer off, a phone can hand one task to Romulus cloud, which asks Claude on the server within a monthly allowance; on a paid plan a repeating task can run there too. Finance, the Locked profile and private tasks are never sent to it.

## Privacy, in short

Everything you connect stays on the computer where you connected it. Keys, tokens and sync keys are encrypted with the operating system's own encryption and never synced. The sync key, which is the password to your lists, is kept only there on the computer and in app storage excluded from backups on the phone, and can be rotated from Settings. The Locked profile is encrypted on your device before it is uploaded. The Locked profile and Finance are never given to a cloud AI. Sync goes through the Romulus server or a Supabase project *you* own, and the sync table is closed to anyone without the list's key. On the Romulus server every list is encrypted end to end on your device, so it holds only ciphertext; on your own project one button in Settings does the same. Photos, screenshots and the files the local model downloads are encrypted on the device before they go up. There is no telemetry. Details in [SECURITY.md](SECURITY.md); the questions to ask before trusting an agent with this much, answered one by one, are in [docs/TRUST.md](docs/TRUST.md).

---

## Working on the code

```
npm install
npm start        # dev mode
npm test         # unit tests (Node's built-in runner, files in test/)
npm run lint     # ESLint, bug-finding rules only (eslint.config.js); CI runs both on every push
npm run dist     # installer into dist/
```

- `main.js` starts the Electron main process and wires the modules: each gets what it shares with the others through `init(ctx)` and lists its IPC calls in `handlers`.
- `main/` is the desktop plumbing: window and tray, saving tasks, config and encrypted secrets (`store.js`), calendar sync and accounts, Gmail dates, the morning look-ahead, Finance, downloads.
- `agent/` is the Agent: routing between lanes, the Claude runner, the other cloud AIs (`providers.js`), the local-model lane and its tools and browser, AI connections (`ai-connections.js`, `claude-auth.js`, `openrouter-connect.js`), the usage-limit hold, the weekly memory tidy, skills and site notes.
- `preload.js` is the bridge between the two.
- `renderer/` is the UI. `index.html` holds the markup, `styles.css` and a stylesheet for each feature beside it (`finance.css`, `home.css`...) the look, `js/*.js` the page scripts. Plain scripts, no bundler: they share one global scope and load in the order `index.html` lists them, ending with `init.js`. Declare a top-level name in one file only.
- `mobile/` wraps the same UI in Capacitor for Android. `supabase/` holds the sync project's SQL (`setup.sql` is the one-paste version) and edge functions. `minipc/` has scripts for running the local model on a second machine, which takes local tasks for every device through sync ([docs/second-machine.md](docs/second-machine.md)).

[CONTRIBUTING.md](CONTRIBUTING.md) has the ground rules; the one that matters most is that the Agent's "ask before anything final" stays enforced in code.

### Sign-in clients

One-click Google and Microsoft sign-in needs the app's own OAuth clients in `oauth-clients.json` (see `oauth-clients.example.json`; git-ignored). The official builds carry the maintainer's. A build without one still works: people paste their own Google Cloud credential in Settings → Calendars.

### Releases

One version number (`package.json`) covers every device: the desktop installers and the Android APK of a release all carry it, and each installed copy picks the new version up on its own. Computers (`main/updater.js`) check the releases repository every four hours, download quietly and install when idle; the phone (`mobile/update-phone.js`) checks a few times a day and shows an **Update** banner, since Android won't replace an app without a tap. So a release reaches the phone and both computers within hours of each other, each on its own schedule. Settings → Device sync lists every device with the version it runs (and **behind** when another runs a newer one), and on the phone Settings → Updates has **Check for updates**, which looks right away.

**Releasing to every device:** bump the version in `package.json`, commit, and push a `v<version>` tag. That runs `.github/workflows/release.yml`, which builds Windows, Linux and macOS installers and the signed Android APK on GitHub's runners and publishes them all to the public releases repository named in `package.json` → `build.publish`. Building and publishing are separate jobs, and only the publishing ones get the token for that repository, because the builds run hundreds of npm packages (`release-desktop.yml`, `scripts/publish-release.js`). It needs these repository secrets:

| Secret | What |
|---|---|
| `RELEASES_TOKEN` | Personal access token that can write to the releases repository. Keep it in an environment named `release` (Settings → Environments, limited to `main` and `v*` tags) rather than with the repository secrets, so no other job can ask for it. A classic token's `repo` scope covers every repository you own; a fine-grained one for the releases repository alone is safer, but check it with a release, since GitHub has refused uploads from one before. |
| `ANDROID_KEYSTORE_BASE64` | The Android signing keystore, base64-encoded (`base64 -w0 release.keystore`). Without it the phone build is skipped. |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Its password, key alias and key password. |
| `OAUTH_CLIENTS_JSON` | Optional: the app's own Google / Microsoft sign-in clients. |
| `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`, `APPLE_TEAM_ID` | Optional: an App Store Connect API key (Admin role). With them the iPhone app is built and uploaded to App Store Connect too. |

The stores (Google Play, the App Store, the Microsoft Store) and the signing that removes the install warnings on Mac and Windows are covered in [docs/store-release.md](docs/store-release.md): each switches on once its secrets are set.

Make the keystore once (`keytool -genkeypair -v -keystore release.keystore -alias romulus -keyalg RSA -keysize 2048 -validity 10000`) and keep it safe: Android only installs a new APK over an old one when both are signed with the same key, so losing it means everyone reinstalls. A phone that has a debug build from `./gradlew assembleDebug` must uninstall it once before the first signed release goes on (sync brings the tasks back). The Mac and Windows installers stay unsigned until their signing secrets are set; the release workflow lists them.

`npm run release` is the quick path for Windows only: it bumps the version, builds the installer on this machine and publishes it. The phone and the other systems only get a version that went through the tag workflow.

Never add `seed-config.json` or `oauth-clients.json` to a build you share, and never share an APK built with your own `mobile/sync-config.json`: both hold keys to your lists.

### Phone app (Android)

```
cd mobile
node prepare-www.js        # copies renderer/ and bakes in sync-config.json
npx cap sync android
cd android && ./gradlew assembleGithubDebug
```

Needs `JAVA_HOME` (JDK 21) and `ANDROID_HOME`. The APK lands in `mobile/android/app/build/outputs/apk/github/debug/` (`assemblePlayDebug` makes the Google Play build instead, with no update banner); it updates an installed copy in place. Its version comes from the root `package.json`. Without a `mobile/sync-config.json` the build bakes in no keys, and the phone is connected by pasting the sync code into Settings → Device sync; that is how the public APK from the releases page is built (see Releases below).

### Phone app (iPhone)

The same web UI in Capacitor's iOS project, `mobile/ios`. On a Mac with Xcode: `cd mobile && node prepare-www.js --store appstore && npx cap sync ios && npx cap open ios`, then run it on a phone from Xcode. Releases are built and uploaded to App Store Connect by the tag workflow, no Mac needed. The Health tab reads Apple Health there (Health Connect on Android). Voice, "Hey Romulus" (while the app is open), calendar sign-in, the Face ID Finance vault, share links and the five home-screen widgets have Swift versions too; only sharing into Romulus from other apps is Android-only. [docs/store-release.md](docs/store-release.md) has the App Store steps.

### Where your data lives

Tasks are in `tasks.json` in the app's user-data folder (`%APPDATA%\Romulus` on Windows, `~/Library/Application Support/Romulus` on macOS, `~/.config/Romulus` on Linux; copies before 1.0.3 used a `Tasks` folder, moved on first start). The file is encrypted under a key tied to your account on that computer, so a copy of it opens nowhere else: to back up, use **Settings → Backup file**, which saves the lists, notes, hours, health totals and the pantry to one file you keep (never Finance, keys or connected accounts) and restores from it by merging. Config and keys are in `config.json` next to it, secrets encrypted the same way.

### Desktop behaviour

The installed app starts at login (toggle in the tray menu), hides to the tray when closed, and reappears when the screen wakes or unlocks. Windows keeps a new tray icon under the ^ by the clock until you drag it onto the taskbar (the first time the window hides there, a notice says so), and won't let an app pin itself: Start menu → right-click **Romulus** → Pin to taskbar.

### Theme

Settings → **Theme** takes CSS. The whole look is CSS variables, so a re-skin is a handful of overrides:

```css
:root{
  --bg:#16161D; --surface:#1F1F28; --ink:#E6E6EA;
  --muted:#9C9CA8; --faint:#6E6E7A; --hairline:#33333E;
  --chip:#2A2A35; --accent:#8FA3FF;
}
```

### Quick reference

- Enter adds a task (date, time and tag are optional and stay sticky for batch entry)
- `/` jumps to the input · Ctrl+F (Cmd+F) searches
- ↑/↓ select · Space completes · Enter expands · Delete removes · Esc deselects
- Drag the dots on a row's left edge to reorder; click a tag chip to filter
- Hover a row for edit / expand / delete; overdue and due-today rows get a snooze button
- A repeating to-do shows its streak: how many in a row were ticked off on time
- Notes: + Add a note in a group; drag cards between groups; highlight lines in a description for **→ To-do** or **→ Agent**; search box above the groups (Ctrl+F); **Pin** on an open note keeps it at the top of its group (drag it above the pinned ones or below them to pin or unpin)

## License

[MIT](LICENSE).
