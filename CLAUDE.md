# Working on Romulus

The map for anyone (or any Claude session) changing this code. Each source file starts with a comment
that says what it does; read that first, then this for how the pieces fit and the rules.

## Layout

| Folder | What it is | Loaded how |
| --- | --- | --- |
| `main.js`, `main/` | Electron main process: window, tray, store, updater, Finance, calendars, Gmail dates, screen helper | `require` |
| `preload.js` | The only bridge from the page to `main/` (IPC). New page-to-main calls go here and in `main/window.js`'s guard | Electron preload |
| `agent/` | The Agent: routing, the Claude runner, other cloud AIs, the local-model lane, the agent browser, skills (`agent/skills/*.md`) | `require`, no Electron, so tests can load it |
| `renderer/` | The page: `index.html`, `styles.css` (the base, the add box and the list, the tab bar) with a stylesheet for each feature beside it (`finance.css`, `home.css`, `agent.css`...), `js/*.js`. Also the screen helper page (`overlay.html`, `overlay.js`) | plain `<script>` tags, no bundler |
| `mobile/` | Capacitor wrapper (Android, iOS). `prepare-www.js` copies `renderer/` in; `*-phone.js` back the page with native plugins | |
| `supabase/` | Sync project: `setup.sql`, `migrations/`, edge `functions/` | |
| `minipc/` | Setup for the local model's own computer (Linux) | |
| `test/` | `node --test` unit tests, one file per module | `npm test` |

## Where each feature lives

| Feature | Page (`renderer/js/`) | Behind it |
| --- | --- | --- |
| Lists, task rows, subtasks | `lists.js` (drawing a list, the filter menu), `task-row.js` (one row), `task-panel.js` (the open task: `buildPanel`), `task-options.js` (the option cards in it), `list-cards.js` (a yes the Agent waits on, suggestions), `task-actions.js`, `core.js`, `recur.js`, `quick-add.js`, `swipe.js` | `main/persistence.js`, `main/store.js` |
| Home (message Romulus: a conversation, each message a task card; full-screen chat on a phone) | `home.js`, `home-ask.js`, `home-flow.js` (one thread: which task a message goes on, and what Romulus says first: the morning brief, a task finished or waiting), `home-first.js` (a new install: what a waiting message offers when no AI is connected), `home-made.js` (Chat / Tasks, Approve on a card), `home-pantry.js` ("what's in my pantry" as picture tiles from the Kitchen tab, no AI), `home-sense.js` (answer a message now, give it to the Agent, or ask him which, and remember his pick), `home-sources.js` (the other things a quick answer reads: notes, kitchen, groceries, health, hours, group, email, and which AI may read them) | `task-actions.js` `addTask`, the Agent's task conversations (`agent-chat.js` `agentSay`), quick answers about his day with no task made (`home-ask.js`; a computer asks through `main/home-ask.js`, a phone with its own AI keys through `phone-ai.js` and `mobile/cal-phone.js` `calEvents`; a phone with none asks a computer through the synced conversation, `homeRelayAsk` and `homeServe`, then Romulus cloud, `cloud-agent.js` `cloudAgQuick` and `supabase/functions/home-ask`) |
| A to-do's date: one popup to type or pick the day, an end date, a time, a reminder and a repeat (on the add box, a row's date chip, the open task) | `date-pop.js`, `date-pop.css`, `due-picker.js` (the add box's Date button), `task-reminders.js` | `core.js` `dateInfo`, `task-actions.js` `parseSpokenTask` (days typed in a title), `recur.js`; fields `due`, `dueTime`, `dueEnd`, `dueEndTime`, `remind` |
| Buttons, search, keys | `wiring.js` (the add box, tab buttons, search, keys, phone-only switches), `wiring-ai.js` (Settings: AI connections), `wiring-log.js` (Settings: how-tos, the Agent's log), `wiring-school.js` (course calendar links into the School list, the class sweep), `command-bar.js` (Ctrl+K), `tab-slide.js` (swipe or scroll sideways to the next tab), `tab-more.js` (a narrow computer window: the tabs that fit, the rest under More; a wide one shows them down the left side, `styles.css`) | |
| Start-up | `init.js` (loads last) | `main.js` |
| Sync, pairing, devices | `sync.js`, `sync-crypto.js`, `hosted-sync.js`, `pair.js`, `devices.js`, `device-alone.js` (a device that may be syncing alone), `usage-share.js`, `shared-settings.js`, `update-sync.js` | `supabase/`, `agent/supabase.js` |
| Agent tab | `agent-*.js`, `busy-line.js`, `goals.js`, `triggers.js`, `standing.js`, `seat-map.js`, `link-email.js`, `same-ask.js` | `agent/routing.js`, `agent/runner.js`, `agent/local-lane.js` (the local model's run loop; its parts are `agent/local-lane-*.js`: `-base` shared context and state, `-model` talking to Ollama, `-helpers` helper AIs, `-prompts` rules and tools it is given, `-task` one task's prompt and tool loop, `-coach` coach briefs and study plans, `-legion` #legion research), `agent/providers.js`, `agent/task-context.js`, `agent/learned-sync.js` (what it learns, shared between computers), `agent/form-files-sync.js` (his files for forms, on every computer), `agent/ai-choices-sync.js` (the AI order and models, on every computer) |
| Apps the Agent may use (Notion, Todoist, Zapier...), and one folder on the computer it may work in (its own tab on a computer) | `apps.js`, `app-logos.js` (their logos) | `agent/apps.js`, `agent/apps-catalog.js`, `agent/apps-auth.js`, `agent/apps-mcp.js`, `agent/folder-tools.js` (the folder), `agent/folder-code.js` (scripts it runs there after a yes), `agent/office-text.js`, `agent/shopify-tools.js` (his Shopify store, through its Admin API), `agent/spotify-tools.js` and `agent/spotify-auth.js` (his Spotify, through its Web API), `agent/runner.js` `prepareAppTools` |
| Groceries | `grocery-list.js`, `cart-pictures.js` (pictures for an order's cards saved without one), `ebt-alerts.js`, `order-match.js` | `agent/grocery.js`, `agent/previews.js` (the pictures) |
| Finance | `finance*.js`, `bill-reminders.js` | `main/finance*.js`, `mobile/finance-phone.js` |
| Kitchen | `kitchen.js` (the page: the tab and its buttons, its sync row, grocery hand-offs), `kitchen-cards.js` (the Meals view, a recipe as a row), `kitchen-ideas.js` (Ideas from your pantry), `kitchen-pantry.js` (the Pantry view), `kitchen-recipes.js` (the Recipes and Shopping list views), `kitchen-food.js` (units, food names, ingredient lines), `kitchen-data.js` (the shape of `state.kitchen`, merging two devices), `kitchen-meals.js` (what he can make, cooking, pantry asks), `kitchen-shop.js` (the shopping list, stocking the pantry), `kitchen-aim.js`, `kitchen-week.js`, `kitchen-photo.js`, `meal-ideas.js`, `pantry-pictures.js`, `pantry-photo.js` | `main/kitchen-ai.js`, `agent/meal-ideas.js` |
| Family / Group | `family.js` | `supabase/migrations` |
| Calendar tab (day, week, month; every connected calendar's events beside the tasks; drag to make, move and resize) | `cal-view.js`, `cal-data.js` (reading and keeping events, layout), `calendar.css`; `calendar-view.js` is the tab switcher | `main/calendar-accounts.js` `cal:range` / `cal:add-event` / `cal:edit-event` / `cal:delete-event`, `agent/calendars.js` `range`; a phone reads through `mobile/cal-phone.js` `calEvents` |
| Instant calendar answers on Home ("what's next", "am I free at 3 friday"), no AI asked | `cal-answer.js`, `home.js` `homeCalAnswer` | the Calendar tab's events (`cal-data.js`) |
| Notes, Hours, Year in review | `ideas.js`, `hours.js`, `year-review*.js` | |
| Screen time (what he was doing on each device, a quarter hour at a time, as a kind and a short name; its own tab, and the last screens of the Year in review) | `screen-time.js` (kinds, joining devices, the year's numbers), `screen-time-view.js` (the tab, collecting, the sealed `:screen` sync row), `screen-time.css` | `main/screen-time.js` (the window in front on a computer; his own model, never a cloud AI, for a window with no rule), `mobile/android` `ScreenTimePlugin.java` (the phone's own app usage), `supabase/migrations/20261209_sync_screen_key.sql` |
| Calendars and email accounts | `calendars.js`, `connect-accounts.js` | `agent/calendars.js`, `agent/ics.js` (reading .ics files), `agent/calendar-add.js` (events the Agent adds), `main/calendar-accounts.js`, `main/gcal-sync.js`, `mobile/cal-phone.js` |
| Settings | `settings.js`, `tab-picker.js`, `local-model.js`, `setup-list.js`, `welcome.js`, `demo.js` (example to-dos), `backup.js` (backup file) | `main/store.js` |
| Screen helper | `renderer/overlay.*` | `main/overlay.js`, `agent/overlay-ask.js`, `agent/pc-control.js` |
| Romulus cloud (Agent tasks on the server, repeats with every device off) | `cloud-agent.js`, `cloud-agent-words.js` (what a task says when it can't go) | `supabase/functions/cloud-agent`, `supabase/migrations/2026112*_cloud_agent*.sql` |
| Browser tasks on a phone alone (Romulus cloud works a browser inside the Android app, step by step; the guards run on the phone) | `phone-browser.js`, `cloud-agent.js` `cloudAgBrowse` | `mobile/android` `AgentBrowserPlugin.java`, the `browse` action of `supabase/functions/cloud-agent`, `supabase/migrations/20261202_cloud_agent_browser.sql`, `supabase/migrations/20261224_cloud_agent_browser_caps.sql` (the spending caps on every step) |
| A browser for scheduled runs with every device off (rented by the minute, logged-out page reading only; the guards run in the function and have no yes) | none | `supabase/functions/cloud-agent` `server-browser.mjs` (plain JavaScript so `test/server-browser.test.js` can load it; its page functions and guard words are copied from `phone-browser.js` and the test holds them equal; a guard rule goes in all three browsers, `test/browser-guards-same.test.js`), `askWithBrowser` in `index.ts`, `supabase/migrations/20261203_cloud_agent_server_browser.sql`, the `BROWSER_API_KEY` secret |
| Message Romulus from Telegram, Discord, Slack, WhatsApp or iMessage (Mac) | `chat-apps.js` | `main/chat-apps.js`, `agent/chat-apps.js`, `supabase/functions/whatsapp`, `supabase/migrations/20261201_whatsapp.sql` |
| Phone notifications, reply in the notification | `push.js` | `supabase/functions/push`, `supabase/migrations/20261125_push.sql`, `mobile/android` `Push*.java` |
| Updates | `update-desktop.js`, `whats-new.js` (patch notes once after an update; `release-notes-data.js` is generated) | `main/updater.js`, `mobile/update-phone.js`, `scripts/release.js`, `scripts/release-notes.js` (notes from the commits) |

## Rules for the page scripts

- **One global scope.** Every `renderer/js` file shares it, in the order `index.html` lists them. A
  top-level name may be declared in one file only. `test/renderer-globals.test.js` fails on a clash, on a
  file no page loads, on a file calling another file's function at load time before it is loaded, and on a
  `typeof x==='function'` check for a name another file declares inside a block (in a `'use strict'` file that
  name is not a global: share it with `window.x=x`, as the bottom of `kitchen.js` does).
- **New page file:** add its `<script>` tag to `index.html` before anything that uses it at load time,
  and give it a header comment like the others.
- **Logic worth testing goes above the DOM code,** exported with
  `if (typeof module !== 'undefined' && module.exports) module.exports = {...}`, so a test can `require`
  it (see `kitchen-*.js`, `finance-*.js`). Code that touches the page sits below that, often inside
  `if (typeof document !== 'undefined') { ... }`.
- **Stylesheets:** a feature's rules go in its own file in `renderer/` (`finance.css`, `home.css`...), named in
  a header comment and linked in `index.html` after `styles.css`. The order of those links is the cascade: when
  two rules weigh the same, the file linked later wins, so a new file goes at the end of the list and a rule
  that must beat another stays after it.
- **Prefix names in big feature files** (`kUnit`, `kitchenUI`) so they don't collide with the rest.

## Keeping files workable

- When a file passes about 600 lines, split it by feature the next time you're in it, the way Finance
  is (`finance-core.js`, `finance-csv.js`, `finance-bills.js`...). Move code only; don't change it in
  the same commit. The biggest now: `renderer/js/home.js`, `renderer/js/settings.js`, `renderer/js/family.js`.
- A change in `agent/` or `main/` gets a test in `test/` when it has logic (no Electron needed there).
- Small shared helpers live in `agent/util.js` (Node: `dayKey`, `monthKey`, `hostOf`, `siteOf`, `escapeRe`,
  `escapeHtml`) and `renderer/js/util.js` (page: the same but `siteOf`, plus base64 and picture shrinking). Look
  there before writing a date formatter, URL parser or escaper of your own.
- The walls between the folders are tested, not just written down: `test/architecture.test.js` (which folder may
  require which, what a page script may touch), `test/architecture-bridge.test.js` (`preload.js`, the handlers and the
  guard agree) and `test/architecture-secrets.test.js` (keys only through `main/store.js`, never synced). A failure
  says what to do instead. Their lists of known exceptions only shrink: fix one, then delete its line.
- `npm run lint` and `npm test` run on every push (`.github/workflows/ci.yml`), and the tests again before a release.

## Rules a check enforces

These fail `npm run lint` or `npm test` on anything new, with a message that says what to do. Old cases
sit on a baseline (`scripts/repo-checks-baseline.json`) that only shrinks: after fixing one, or moving code
between files, run `npm run ratchet`. It refuses while there is a new problem. Don't add to the baseline
by hand to get a check to pass.

| Rule | Check |
| --- | --- |
| No emoji in UI text, notes or prompts | lint rule `romulus/no-emoji` (app JavaScript); `test/repo-checks.test.js` (HTML, CSS, skills, site, cloud functions) |
| Use `dayKey`, `monthKey`, `hostOf`, `siteOf`, `escapeRe`, `escapeHtml` from the two `util.js` files | `romulus/use-shared-helpers`, counted: the number may not rise |
| No new `setTimeout(fn, 0)`; no new empty `catch` (a comment inside saying why is enough) | `romulus/zero-delay-timer`, `romulus/empty-catch`, counted the same way |
| A code file stays under 600 lines; one already over may not grow (the HTML pages are not counted) | file-size check, a ceiling per file |
| Every file in `renderer/js/`, `agent/`, `main/` starts with a comment saying what it does | header check |
| A file keeps its line endings: never both kinds in one file, and a CRLF file stays CRLF | line-endings check |
| Every `agent/` and `main/` module is loaded by a test, itself or through a module that requires it | tests-for-logic check, a list of the ones that are not yet |

The lint rules are in `scripts/eslint-rules/` (tested by `test/eslint-rules.test.js`), the other checks in
`scripts/repo-checks.js`. A correction that comes up twice in review belongs there as a new rule, not here as a sentence.

## Ground rules (also in CONTRIBUTING.md)

- The Agent never buys, sends, submits, books or deletes without a yes from the user on that task.
- Keys go through `main/store.js` (encrypted) and are never synced. Finance and the Locked profile are
  never sent to a cloud AI.
- No personal details in the repo: this repository is public. Fixtures use example names.
- UI text is plain English for someone who has never seen the code. No emoji in UI text, notes or
  prompts (`no-emoji.js` strips ones that come in from outside).

## Practical notes

- About one file in six uses CRLF line endings, the rest LF. Keep a file's existing endings; scripted rewrites
  (sed, node) tend to write LF and turn the whole file into a diff (the line-endings check catches both).
- Several sessions may work in this folder at once. Check `git status` / `git log` before committing,
  and stage only your own hunks.
- Supabase migrations are applied by hand in the SQL editor; add the file under `supabase/migrations/`
  and keep `setup.sql` in step.
- `npm start` runs the app from source; `npm run dist` builds the installer.

### Seeing a change to the page: `npm run shots`

- `npm run shots` starts the real app (Electron, `main.js`, `preload.js`, `renderer/index.html` as they are) with
  a throwaway data folder, the network off and made-up example data, opens every tab and screen in
  `scripts/shots/feature-map.json`, and saves a picture of each in `shots/` (git-ignored). About 20 seconds; it
  runs in a cloud session with no screen (under `xvfb`). Options and steps: `scripts/shots/README.md`.
- What it proves: every tab draws, the page reports no error there, and the one thing the map says must be
  showing is. It exits 1 otherwise, so run it after any change under `renderer/`, also one that only moves code.
- A change to what the page looks like or does attaches its pictures to the pull request. Show the exact state:
  `npm run shots -- --tab kitchen --size phone --do "click ..." --do "type ..."`. Say "I did not open the app"
  only when this command cannot run.
- It also runs on every push and pull request (the `shots` job in `.github/workflows/ci.yml`), at both sizes; the
  pictures are kept with the run as the `shots` artifact.
- A new tab gets one line in `scripts/shots/feature-map.json` (`test/shots.test.js` fails until it has one).
- It cannot show the phone's native plugins, anything that needs an account or the network, or Finance past
  its set-up screen.
