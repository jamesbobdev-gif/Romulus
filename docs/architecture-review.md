# Architecture review: what to restructure next

This is a review of how Romulus is put together, written for whoever decides what structural work to do
next. It changes no code. It was written against `main` at commit `4011cd0` (v1.3.178). Other work is in
flight that splits the largest files, so line numbers below will drift; function and constant names are
the stable reference.

The guiding idea, from Lauren Tan's talk "All Code Is Slop (Except Mine)": when most code is written by
coding agents, the cheapest place to stop a mistake is the design of the codebase and its automatic
checks, then tests that run the code, then written rules, and human review last. Agents copy what
already exists, so a rule that lives only in prose or in "every call site remembers" will eventually be
missed. Each proposal here therefore ends with the check that would keep it fixed.

Not covered, because other sessions are already doing it: splitting `renderer/styles.css`, `finance.js`,
`kitchen.js`, `lists.js`, `wiring.js` and `agent/local-lane.js`; the boundary test
(`test/architecture.test.js`); new ESLint rules and the file-size ratchet; the screenshot script.

## How the evidence was gathered

Six read-only passes over the code, one per question, plus a direct read of `main.js`, `preload.js`,
`main/window.js`, `main/store.js`, `agent/runner.js`, `agent/apps-mcp.js`, `agent/browser-proxy.js`,
`renderer/js/phone-browser.js` and `renderer/js/home-sources.js` to check the findings that matter most.

- The numbers for the page's global scope come from parsing all 132 page scripts with a real JavaScript
  parser and scope analysis, so a property name is never mistaken for a use of a global. They are a
  floor: names inside strings and writes made through an alias are not seen.
- The other counts are pattern counts and are right to within a few percent.
- Where something was reasoned from the code but not run or traced to the end, it is marked
  **(inferred)**.

## The short version

The outer shell is well designed. The window is sandboxed and locked to the app's own page, every
call from the page passes one sender check, secrets are sealed in one module, the tasks file has one
careful writer on disk, and sync seals data below the feature code so a feature cannot upload plain
text by accident. None of that should be touched.

The weak spots are all of one kind: a rule that is true today because every author remembered it,
with nothing that fails when the next one forgets.

1. **The "yes" rule is enforced by five separately written guards** and three separately written
   readers of the word "yes". Two of the five (phone browser, server browser) are already missing
   rules the computer's guard has, and the tests that hold the copies equal do not notice. The guard
   for connected apps decides "this tool only reads" from the first word of the tool's name, so a tool
   called `check_out_order` runs without a yes.
2. **"Never to a cloud AI" has no single gate.** At least six functions each decide it for their own
   path. The one for Home answers lists what must stay local, so anything new defaults to the cloud.
   The Locked profile is fetched by a general function that the cloud runner also uses for other rows.
3. **The page's 132 scripts share 2,315 global names with no checker that knows them.** A renamed
   function fails only when someone clicks the thing that calls it.
4. **The task list in memory has no owner.** 21 files push tasks into it directly and 10 files write
   deletion markers by hand.
5. **The same code exists in up to six copies** across computer, phone and server, and the copies that
   matter most are the safety word lists.

The first five things to do are at the end.

## What is good and should be left alone

These are worth naming so that nobody "improves" them.

| Design | Where | Why it is right |
| --- | --- | --- |
| One guard on every page-to-main call | `main/window.js` `guardIpc`, installed in `main.js` before any handler | It wraps `ipcMain.handle` itself, so a new handler is guarded without its author doing anything. This is the pattern the rest of this review asks for elsewhere. |
| The window's lock-down | `main/window.js` `createWindow` | Context isolation on, Node off, sandbox on, no navigation away from the app page, no pop-ups, no embedded web views. The page's content policy allows no inline script and no `eval`. |
| Modules without Electron | `main.js` hands each module a `ctx` and collects its `handlers` map | `agent/` and most of `main/` load in plain Node, which is why 1,470 tests can run without Electron. |
| No general-purpose powers on the bridge | `preload.js` | No "read this path", "write this path", "run this command", "get this setting by name" or "evaluate this script" channel exists. File saves go through the system's own dialog. AI keys come back masked (`agent/ai-connections.js` `maskKey`). |
| One writer for the tasks file | `main/persistence.js` `tasks:save`, `main/tasks-file.js` | Encrypted, written to a temporary file and renamed, a backup kept, seven daily copies, and a refusal to save a document that would empty the list (`wipesTasks`). |
| The Agent never writes the tasks file | `agent/runner.js` sends `agent:results`; `renderer/js/agent-results.js` applies them | The model's answer is copied field by field and cannot set the user's reply (`t.reply = null`). So a model cannot write its own yes. |
| Secrets sealed in one place | `main/store.js` `SECRET_KEYS`, `mapSecrets`, `load` | One module, tested, with a careful answer for a computer nobody is signed in to. |
| Sync's edit loop | `renderer/js/sync.js` `syncRowEdit` / `syncPushCas`, `agent/supabase.js` `editRow` | Compare-and-swap with a re-merge on conflict, and sealing below the feature layer. |
| Field-level merge | `renderer/js/field-merge.js`, `history-trim.js` | Pure, small, tested with two simulated devices. |
| Finance in the main process | `main/finance.js` | Passphrase-encrypted vault; the Agent's only way in is `forAgent`, called from exactly one place (`agent/local-lane.js`), in a run that has no web tools. Claude's file reading is denied the vault files by name. |
| The Claude runner's tool limits | `agent/runner.js` `runClaudeOnce` | No permission-skipping flag anywhere. Tools are named, connectors are off (`--strict-mcp-config`), and shell, write and edit tools are denied. |
| The computer's browser guard | `agent/browser-proxy.js` | Every AI (Claude, the other cloud AIs, the local model) drives the browser through this one process. Tool names are an allow-list; Enter is allowed only in search boxes; a yes is used up once (`markSpent`). |
| What may be synced is an allow-list | `renderer/js/shared-settings.js` `SHARED_KEYS`, `agent/ai-choices-sync.js` `pick` | A new setting is not synced until someone adds it. Tests plant a key and check it does not come out. |
| DOM helpers | `renderer/js/core.js` `$` and `el` | Used about 894 and 1,950 times against 40 and 169 raw calls. No inline event handlers anywhere. Text goes in through `textContent` (458 uses); only about nine places build HTML from strings and they escape. |
| Encryption ports with shared test vectors | `sync-crypto` in the page, Node, the server and Java | Four implementations, but held together by known-answer tests, which is the right way when the languages differ. |
| Finance on the phone | `mobile/finance-phone.js` | A thin adapter over the same shared logic the computer uses, tested by running the real files. |

## Findings

### 1. State: where data lives and who may change it

| Data | Authoritative copy | Who writes it | One owner? |
| --- | --- | --- | --- |
| Tasks, notes, hours, health, screen time, kitchen (one document; `currentDoc` in `core.js`) | Computer: `tasks.json`, encrypted. Phone: IndexedDB with a localStorage fallback (`sync.js`, the `store` object). Copies: one Supabase row per list plus side rows. | On disk: `tasks:save` only, with one exception below. In memory: the global `state`. | On disk yes. In memory no. |
| Settings | Three stores: `config.json` (main), about 80 localStorage keys (page), and a synced settings row that mirrors an allow-list of both. | `writeConfig` is called 55 times in 21 files, always as "read the whole object, change it, write the whole object". localStorage is touched directly 216 times in 45 files. | The store is safe; the callers are many. |
| API keys | Computer: `config.json`, sealed. Phone: the Android key store, copied over by a QR code. | `agent/ai-connections.js` | Yes. |
| Sync settings and keys | Computer: `config.json`, read and written by the page through `sync:get-cfg` / `sync:save-cfg`. Phone: localStorage key `tasks.sync.v1`, in plain text. | `syncState.cfg` is assigned 15 times in 4 files. | No. |
| Finance | Computer: `finance.vault`. Phone: a native vault plugin. A passphrase-sealed copy in a sync row. | `main/finance.js` | Yes, with leftovers below. |
| The Locked profile | Only the Supabase row ending `:locked`, encrypted in the page before upload. No local copy. | One button handler in `settings.js`. | Yes. |
| The Agent's conversations | `task.history` on each Agent task, capped at 40 entries. | `agentSay` in `agent-chat.js`, 84 calls in 19 files, with 3 stray direct pushes. | Nearly. |
| Sync progress | Memory only (`syncState.docs`; `seenRows` in `agent/supabase.js`), plus `state.syncBase` inside the tasks file. | `sync.js`, `hosted-sync.js` | Yes. |

**The task list in memory has no owner.** `state.tasks` is referred to 224 times in 56 files. Tasks are
pushed into it directly 31 times in 21 files, at least 7 of them as hand-written object literals
(`bill-reminders.js`, `calendars.js`, `family.js`, `goals.js`, `local-sites.js`). The whole array is
replaced in 10 files. Deleting is "filter the array, then push a deletion marker", written out in 10
files. A task's status is assigned 51 times in 20 files. This works only because `stampChanges` in
`core.js` compares every task with a snapshot afterwards and stamps the ones that changed. It is
robust, but it means there is no place to put a rule such as "a deleted task always leaves a marker"
or "a new task always has these fields".

**There is no definition of what a task is.** About 35 places build one, including two server
functions (`tasks-mcp`, `school-ingest`) that keep their own idea of the shape. The nearest things to a
schema are the loader in `init.js` (it rebuilds every task field by field), `TASK_FIELDS_HANDLED` in
`task-fields.js` (68 names, which a test holds equal to the loader) and `FM_PARTS` in `field-merge.js`.

**The stored document says `v: 1` and nothing reads it.** Old shapes are upgraded by forgiving loaders,
which has worked, but a future change that is not backward compatible has no version to switch on.

**Facts held in two places:**

- Sync key derivation: `deriveSyncKey` in `renderer/js/sync.js` and again in `agent/supabase.js`, held
  together by a comment.
- The list of side rows: `SYNC_SIDE_ROWS` (`settings.js`), `HOSTED_SIDE_ROWS` (`hosted-sync.js`) and
  `setup.sql`. A test polices two of the three. The suffixes themselves (`':prefs'` 24 times,
  `':devices'` 9, `':screen'` 8 and so on) are bare strings.
- The list names `['personal','work','agent','school']`: written inline 14 times. The matching key
  prefix pattern appears in about 10 JavaScript and TypeScript places and about 10 SQL places. Adding a
  fifth list means editing about 20 places.
- Which tabs exist: hard-coded chains in `core.js` (`renderActive`, `isViewTab`) and
  `calendar-view.js`, beside the stored tab order.
- The device's name: the computer's host name (two bridge calls return it), and the localStorage keys
  `tasks.deviceId` / `tasks.deviceName`.
- Shared settings: each lives in localStorage and in the synced row. Because the setters were left as
  they were, `sharedNote` in `shared-settings.js` finds changes by comparing values before each sync.
- EBT settings: the vault, `finance-ebt.json`, and a plain-text localStorage copy (`finance.ebtCopy`,
  touched from 4 files) with a "pending" flag to reconcile them.
- The line that reads the tasks file with a fallback is copied into six modules (`runner.js`,
  `local-lane.js`, `local-tools.js`, `memory-tidy.js`, `gcal-sync.js`, `calendar-accounts.js`).

**One second writer of the tasks file.** `main/gcal-sync.js` writes calendar event ids into
`tasks.json` from the main process and separately tells the page (`gcal:sync-done`). The code re-reads
the file first to narrow the gap, but there are still two writers of one file. Whether a page save can
land in between and lose the ids was not traced **(inferred)**.

**Plain-text leftovers on a phone:** the sync key in localStorage, the EBT copy, and the typed cost
basis for stocks (`finStockAvgCost`). Each is a decision about stored data and is listed under
"needs the owner's decision".

### 2. The one global scope in `renderer/js/`

Measured over the 132 scripts `index.html` loads (32,728 lines):

| Measure | Number |
| --- | --- |
| Top-level names (all of them global) | 2,315: 1,632 functions, 618 `const`, 65 `let` or `var` |
| Used by another file | 725 (31%). The other 1,590 are global by accident. |
| Places one file uses another file's name | 6,939 |
| File-to-file dependencies | 596, of 17,292 possible (3.4%) |
| Files in one dependency loop | 71 of 132, including every hub |
| Dependencies that point at a file loaded later | 128 |
| Checks of the form `typeof someFunction === 'function'` on another file's name | 347 in 72 files |
| Files with a test-export block (`module.exports`) | 84 |
| Files that set `window.something =` | 39 (93 places) |
| Inline event handlers in HTML | 0 |

**Hubs** (how many other files use them): `core.js` 91, `sync.js` 57, `agent-chat.js` 42,
`task-actions.js` 37, `util.js` 28, `calendar-view.js` 23 (for `switchTab` alone), `lists.js` 21,
`settings.js` 19. The most-used names are `state` (66 files), `$` (54), `el` (52), `touch` (40),
`taskWs` (31), `buzz` (29), `voiceToast` (25), `syncState` (24).

**Files that lean on the most others:** `lists.js` (30 files, 158 names), `home.js` (21), `init.js`
(21), `finance.js` (20), `sync.js` (19), `agent-results.js` (18).

**Shared state that is written from elsewhere.** Only 6 of the 65 reassignable globals are reassigned
from another file (`addWsOverride`, `voiceOn`, `lastPanelId`, `navOrder`, `healthWeightChanged`,
`swipeReady`). The real shared mutation is through objects: `state` is changed from 36 files, `fin`
and `syncState` from 3 each.

**Why there is a 71-file loop.** `core.js` is loaded first and used by everyone, but its `persist` and
`renderActive` call up into files loaded much later (`render`, `renderCal`, `renderIdeas`,
`renderHours`, `renderHealth`, `renderScreen`, `renderFamily`, `billAlerts`, `schedulePush`). It works
because the calls happen later, at run time, when everything is loaded.

**What the existing test does and does not check.** `test/renderer-globals.test.js` fails when a file
is not loaded by a page, when two files declare the same name, and when a line starting at the left
margin calls a function from a later file. It cannot see an indented load-time call (which is where
the recommended `if (typeof document !== 'undefined') { ... }` layout puts them), cannot say who uses
what, and cannot notice a call to a function that was renamed or deleted, because ESLint's undefined-name
rule is switched off for the page scripts (`eslint.config.js`: "no-undef cannot know about it"). The
four phone scripts that `mobile/prepare-www.js` pastes into the page use 16 page globals unchecked.

**A full move to ES modules: cost and gain.** The cost is several weeks and real risk: 1,618 import
lines to write; the 71-file loop to break first; 84 test-export blocks and 88 test files that
`require` page files, which would need the files to work as both kinds of module with no build step;
347 `typeof` checks and 32 sibling `require` calls to unpick; and three consumers that depend on
classic script order (the computer, the phone build, the demo build). On the phone, module scripts run
after the pasted-in phone scripts, which could then no longer see names such as `state`.

The gain is real: every file would state what it uses, nothing would be global by accident, and tools
could follow the code. But most of that gain is available for a small fraction of the cost by making
the existing globals *known to a checker*. The recommendation is not to start the full move, and to do
the cheap version (proposal 5).

### 3. The bridge

**Size.** `preload.js` exposes one object, `window.desktop`, with 173 functions: 153 calls and 20
listeners. The screen helper has its own small preload with 11. Handlers are written as a `handlers`
map in 28 modules and registered in `main.js`. Today every call has a handler and every handler has a
call. One listener is dead: `onRouteAsk` (nothing sends `agent:route-ask`).

| Group | Calls |
| --- | --- |
| AI connections, local model, routing | 29 |
| Calendars, mail, feeds | 26 |
| Finance | 24 |
| Agent runs (retry, live view, wallet, how-tos, look-ahead, triggers, Home answers) | 21 |
| Apps | 10 |
| Updater | 9 |
| Files | 8 |
| Tasks file and app | 6 |
| Chat apps | 6 |
| Kitchen | 5 |
| Sync settings | 4 |
| Screen time | 3 |
| Voice | 2 |

**Designed or accreted?** The security shell is designed (see "leave alone"). The surface inside it
has accreted one feature at a time:

- **Names.** Always `prefix:verb`, but 41 verbs are written `like-this` and 18 `likeThis`. Some
  prefixes are historical: `gcal:open-url` is the general "open a web link" call, `gcal:sync-now`
  syncs every calendar, `app:host` lives in the persistence module.
- **Duplicates.** The host name twice (`app:host`, `sync:device-info`). Three link openers with three
  different rules (`gcal:open-url`: any web link; `link:open`: two payment sites only; `live:open`:
  into the agent browser), on top of the window's own handler that already sends web links to the real
  browser. Two "delete calendar event" calls whose arguments are in opposite orders
  (`gcalDeleteEvent(id, calRef)` and `calDeleteEvent(ref, id)`). About nine get/set pairs in four
  naming styles. Three near-identical "install this command-line AI" handlers. The older `gcal:*`
  family beside the newer `cal:*`.
- **Listeners cannot be removed.** 19 of 20 `on...` functions return nothing; only `onVoicePartial`
  returns a remover.
- **Argument cleaning is patchy.** Some lines coerce (`String(...)`, `!!`), most pass values through.
  The sender guard checks who is calling, not what they send; each handler validates for itself.

**Where the guard can be walked around, with no test failing.** `guardIpc` wraps `ipcMain.handle`
only. `ipcMain.on` is not wrapped (no uses today). `webContents.ipc.handle` is not wrapped;
`main/overlay.js` uses it with its own hand-copied sender check. Registering all handlers with
`Object.assign` means two modules that pick the same channel name silently overwrite each other, and a
module left out of the list in `main.js` is silently never registered. No test mentions `preload`,
`guardIpc`, the window's settings or the content policy.

**Calls that give the page more than a strict reading needs.** These are noted, not condemned; most
exist because the page does the syncing.

| Call | What it exposes | Comment |
| --- | --- | --- |
| `sync:get-cfg` / `sync:save-cfg` | The sync keys to the page; and writes back whatever object the page sends, unvalidated | Needed while the page does the syncing. The write could validate its shape. Owner's decision. |
| `gcal:get-cfg` | The Google client secret in plain text | Legacy path. Owner's decision. |
| `ai:phoneCode` | Raw AI keys inside a QR picture | By design: this is how keys reach the phone. The only path that brings keys back into the page. |
| `finance:sharePayload` | The bank access link as text while Finance is unlocked | By design for pairing. Owner's decision. |
| `live:pages` | The agent browser's raw control socket | That socket is full control of that browser, not only a view of it. |
| `live:relay` | The Supabase key and a secret derived from the sync key | Owner's decision. |
| `local:probe` | Fetches a fixed path on any host and port the page names | Returns model names only. |
| `mail:send` | Sends real email to up to ten addresses on the page's word | The yes is a button in the page; main cannot check that it was pressed. |

**The phone has no bridge object, and no single adapter.** `window.desktop` appears 438 times in 50
page files; 122 of those are "is it there?" checks spread over 47 files. Five separate stand-in
objects exist for the phone (`phoneCal`, `phoneAi`, `phoneBrowser`, `phoneFinance`, `phoneUpdate`).
Two files already do it the right way, picking once between the computer's object and a phone object
with the same method names: `calendars.js` (`calApi`) and `finance.js` (`finNative`).

### 4. Copies between computer, phone and server

**Sharing already works, in an odd place.** 84 page files carry the test-export block, and 12 Node
files already load page files directly (`main/finance.js` loads seven `finance-*` files;
`main/home-ask.js` loads `home-sources.js`; `agent/home-ask.js` and `agent/meal-ideas.js` are one-line
re-exports of the page file). So the mechanism for "one file, loaded by both" exists and is proven.
The oddity is that the shared files live in `renderer/js/` and `agent/` reaches into it, which is the
opposite of the layout rule the boundary test wants to enforce.

**True copies, most dangerous first:**

| What | Copies | Held equal by | Risk if they drift |
| --- | --- | --- | --- |
| Guard word lists (buy, submit, final, secret, sign out, checkout, sends-on-Enter, mail and private sites) | `agent/browser-proxy.js`, `renderer/js/phone-browser.js`, `supabase/functions/cloud-agent/server-browser.mjs` | Tests compare the text of each listed pattern. For four patterns the test searches the proxy's source for an exact line, which reformatting would break. | Safety. And they have drifted: see the next section. |
| Page functions the phone and server run inside a web page (`pbPageOutline`, `pbPageClick`, `pbPageType` and four more, about 170 lines) | Phone file and server file | A test compares their source with whitespace removed | Behaviour. Held well enough. |
| Address helpers beside them (`pbHost`...`pbCheckout` against `sbHost`...`sbCheckout`) | Phone and server | Not held equal; separate behaviour tests only | Safety. |
| The "is this a private network address" rule | Six: `agent/helpers.js` `isPublicUrl`, `agent/web-guard.js`, `agent/browser-proxy.js`, the phone file, the server file, `AgentBrowserPlugin.java` | Nothing. They are not identical (two handle more IPv6 ranges). No test mentions the Java file. | Safety. |
| Reading a yes | `agent/helpers.js` `isYes` / `isYesTo` / `answerTo`; `phone-browser.js` `pbIsYes` / `pbApproval`; `cloud-agent.js` `CLOUD_AG_YES` | About 26 sample sentences, not the patterns themselves | Safety. The computer counts only words written after the Agent's newest note (`answerTo`); the phone reads the reply field directly. No test compares the two behaviours. |
| Calendar reading on the phone | `mobile/cal-phone.js` is a hand port of `agent/calendars.js` (`parseIcs`, `when`, the pull loop, the recipe for an event's id) | Nothing. No test loads `cal-phone.js`. | Visible data: if the id recipe drifts, every event appears twice. There are four calendar-file parsers in all. |
| Sync encryption | Page, Node, server (`_shared/sync-crypto.mjs`), Java | Known-answer tests | Low. The page and server files are near-identical and could be one; Node and Java are rightly separate. |
| AI request shaping and model names | `agent/providers.js`, `agent/overlay-ask.js`, `renderer/js/phone-ai.js`, two server functions; a price table in two functions | Nothing | Behaviour and cost, not safety. |
| Home answers prompt | Computer and phone share `HOME_ASK_RULES`; the server function has its own reworded prompt and a hand-mirrored length limit | Nothing | Behaviour. |
| The Agent's repeat rule | `nextRepeatAt` in `agent-chat.js`, and again in SQL in a migration | No test found **(inferred)** | A repeat that runs at a different time on the server. |
| Small helpers | `dayKey`, `monthKey`, `escapeHtml` in both `util.js` files; four emoji strippers; `json`, `rpc`, `clip` repeated between server functions | Light behaviour tests or nothing | Cosmetic. |

**How to make one source with no bundler.** Three mechanisms already exist in the repository and are
enough:

1. A file with the test-export footer loads in Node by `require` and in the page by a script tag.
   That is how the 12 shared files above work today.
2. `agent/agent-browser.js` already copies `browser-proxy.js` and `web-guard.js` out of the app
   archive at run time, because they run as separate programs. A shared file can ride the same copy.
3. `scripts/release-notes.js` already generates a page file from another source. The server (Deno)
   needs a file under `supabase/functions/`, so generate it: a script writes
   `supabase/functions/_shared/<name>.mjs` from the shared file plus an `export` line, and a test
   regenerates it in memory and fails if the bytes differ. Functions are deployed by hand, so nothing
   else needs to change. Whether a function could instead import from outside `supabase/functions/`
   was not checked; the generated copy avoids the question.

For Java, share a file of test cases rather than code, as the encryption already does.

### 5. Safety rules as structure

This is the section that matters most. For each ground rule: is there one point every path passes
through, or do many call sites each remember?

#### Rule A: the Agent never buys, sends, submits, books or deletes without a yes

**How a yes exists.** There is no approval record. A yes is worked out again on every run from the
task's text: `isYes` / `isYesTo` / `answerTo` in `agent/helpers.js`, and `saidYes` in
`agent/agent-browser.js`, which also requires the Agent's question to have asked for it. It counts
only when the run holds exactly one task. It is scoped (to the sites, addresses or apps the question
named) and, in the browser, used up once. A model cannot write it. A message from a connected chat app
or a notification reply can, which is intended; so can any device holding the sync key **(inferred)**.

The test `tasks.length === 1 && saidYes(tasks[0])` is written out six times in `agent/runner.js`
rather than worked out once.

**The guards.** Five, written separately:

| Surface | Guard | Fails closed? |
| --- | --- | --- |
| Browser on the computer, for every AI | `agent/browser-proxy.js`, one chain of refusals | Tools: yes (allow-list). Enter: yes (search boxes only). Final buttons: no. It is a list of words in four languages, with a second list (`COMMIT`, `COMMIT_WHOLE`) for subscribe, free trial, bid, and a bare Confirm, Accept or Join. A button with other wording passes. |
| Browser on the phone | `pbRefusal` in `renderer/js/phone-browser.js` | Same word-list approach, as a copy. |
| Browser on the server | `sbRefusal` in `server-browser.mjs` | Same, a third copy; there is no yes at all here, so anything matched is refused outright. |
| Connected apps, the folder, Shopify, Spotify, scripts | `agent/apps-mcp.js` `classify` and `allowed` | No, see below. |
| Mail tools | `agent/mail-mcp.js` `finalOk`, `needNamed`, `needSend`, called by each tool | Each tool must call them. |
| Screen helper | `agent/pc-control.js` `finalStep` | Judged from the reason the AI gives for a click, which the file itself notes cannot catch an AI that misdescribes the click. One yes covers one step. |

**Three concrete gaps found.** Each was checked in the code.

1. **Connected apps: the first word decides.** `classify` treats a tool as read-only when the first
   word of its name is in `READ_FIRST` (get, list, find, check, show, view...), whatever follows. So
   tools named `check_out_order`, `show_and_delete` or `get_or_create_payment` are classed as reads and
   run with no yes. A remote server's own "read only" hint is also trusted outright. Separately,
   `FINAL_ANY` (the words that always need a yes) has no post, comment, message, tweet, buy or
   checkout, so `post_message` and `buy_item` count as ordinary changes and run without a yes once the
   user has ticked "may make changes" for that app.
2. **The phone and server browsers are missing rules the computer has.** `COMMIT` and `COMMIT_WHOLE`
   do not exist in either copy (the word appears 5 times in the proxy, 0 in the others). "Subscribe",
   "Start free trial", "Place bid" and a bare "Confirm" or "Accept" are refused on the computer and
   not on the phone or the server. The phone's Enter rule is also narrower: it refuses Enter on
   checkout pages and in fields that send on Enter, where the computer allows Enter only in search
   boxes. The equality tests list seven patterns by name, so a rule that exists on one side only is
   invisible to them.
3. **Nothing forces a new surface to have a guard.** Four ways a new feature could act with no yes and
   no failing test:
   - add a tool server to `runClaudeOnce` with one `allowed.push('mcp__...')` line. No test loads
     `agent/runner.js`; three tests match pieces of its text;
   - add a field to the Agent's answer that `runner.js` or `agent-results.js` then acts on. Existing
     fields are each cleaned by hand (`cleanEvents`, `cleanEmail`, `standing.clean`); there is no list
     of the fields an answer may carry;
   - add a built-in tool marked as a read, or a new branch in `apps-mcp.js` `call` that forgets
     `allowed` (it is checked four times, once per branch);
   - add a bridge call that the page makes when an Agent result arrives.

**Verdict.** Each guard is careful about its own surface, and the computer's browser guard is a
genuine single point. But the rule as a whole is held by five guards and three yes-readers, and two of
the five have already fallen behind.

#### Rule B: keys go through `main/store.js` and are never synced

**Verdict: the best enforced of the three, mostly by structure.** The page never holds an AI key
(masked on the way out, write-only on the way in), and the page builds the sync payloads, so it cannot
sync what it does not have. Every sync payload is built from an allow-list. Backups list their fields
and include no settings file.

What would not fail today:

- **Sealing is by field name.** `SECRET_KEYS` lists the names that get sealed (`anthropicKey`,
  `refresh_token`, `botToken`...). A new secret saved under a name not on the list is written to
  `config.json` in plain text, with no failing test **(inferred from the code; the tests cover listed
  names)**.
- A new secret kept in localStorage and added to `SHARED_KEYS`, or a new main-side sync file that
  reads the settings object directly.
- No test says "no value from a sealed field appears in anything that leaves the computer".

The exceptions are deliberate and listed under the bridge: the sync keys are visible to the page, and
on a phone they sit in localStorage in plain text.

#### Rule C: Finance and the Locked profile are never sent to a cloud AI

**Verdict: Finance in the main process is structural. The rest is several separate filters plus
"nobody has included it yet".**

Structural today: the vault is encrypted; `forAgent` is reachable from one place only; the cloud
runner is denied the vault files; the screen helper refuses while Finance is on screen; tasks reach
cloud AIs through one intake (`queuedAgentTasks` and `isClaudeLane`), and a task that has seen Finance
data is pinned to the local model (`financeSeen`).

Weak:

- **No single question "may this go to a cloud AI?"** At least six functions answer it for their own
  path: `privateMatch` / `laneOf` in `agent/routing.js`; `homeAskSendable` in `renderer/js/home-ask.js`;
  the filters in `main/home-ask.js`; `homeSrcLocal` in `home-sources.js`; `cloudAgWhyNot` in
  `cloud-agent.js`; `leaksPrivate` in `agent/helpers.js`; and a check in `agent/memory-tidy.js`.
- **Home sources default to the cloud.** `HOME_SRC_HOME = ['health', 'mail', 'notes']` lists what must
  stay on the user's own model. Anything not on the list may go to a cloud AI. Finance is safe only
  because nobody has written a Finance source; the file's own comment says "Finance never goes,
  whichever", and no test would fail if someone added one.
- **Decrypted Finance data sits in the page's global scope** (the `fin` object in `finance.js`), in
  the same scope as every script that builds a cloud prompt. Nothing but habit stops one reading the
  other **(inferred)**.
- **The Locked profile is fetched by a general function.** `agentRow(suffix)` in
  `agent/task-context.js` takes any suffix. Only `agent/local-lane.js` asks for `':locked'` today; the
  cloud runner calls the same function for `':prefs'` and `':standing'` two lines of code away from
  being able to ask for the other. Tests cover the Locked profile's encryption, not who may read it.
- **The local model's outbound check names three tools** (`web_search`, `read_page`,
  `browser_navigate`). A new local tool that sends data out is unchecked.
- **Handing a task from the local model to a cloud AI** checks for money, private words and the
  helper path, but whether earlier local notes in the task's history could carry Locked values into
  the cloud prompt was not traced **(inferred)**.
- The server cannot check anything; its own comment says the app simply does not send these.

No test asserts that Finance or Locked text is absent from an assembled cloud prompt.

### 6. Copied workarounds

Counts over about 58,800 lines in 279 source files.

| Pattern | Count | Shared helper? | Judgement |
| --- | --- | --- | --- |
| `try` blocks | 1,282 | | |
| ...with an empty `catch` | 578 (42%): page 337, `agent/` 151, `main/` 53 | None | The largest real smell. Many are fine (storage, notifications, optional features), but nothing separates "expected to fail" from "forgotten". The page has 3 logging calls in total, so a swallowed failure leaves no trace. ESLint's rule for this is switched off on purpose. |
| `.catch(() => {})` and similar | 194 | None | Same. |
| `typeof X === 'function'` on another file's name | 376, over 252 names | None | A structural smell: a hand-made optional import that fails silently when the name changes. Mostly there so tests can load the file alone. |
| "Is the bridge there?" checks | 122 in 47 files | Two local adapters | See the bridge section. |
| Direct localStorage calls | 216 in 45 files; 39 inline "parse or default" with their own `try` | None; no list of key names | Easy to fix once. |
| Hand-built date keys (`padStart(2, ...)`, `getFullYear() + '-'`) | 74 and 16, against 14 calls to `dayKey` | `dayKey` exists and is rarely used | Against the written rule. |
| `toISOString().slice(0, 10)` | 13 | | This gives the day in UTC, not the user's day. `renderer/js/grocery-list.js` (`today =`) and one place in `agent/local-lane.js` look like they would be a day off in the evening. Not confirmed as bugs; worth a check and a lint rule. |
| Retry loops | About 12 separate ones; exponential back-off written three times | `editRow(..., {tries})` in `agent/supabase.js` is the nearest | Mild. |
| Inline sleep (`new Promise(r => setTimeout(r, ms))`) | 21, plus local `sleep` constants | None | Trivial. |
| Hand-written debounce | 11 in 10 files | None | Trivial. |
| `setInterval` | 68; 50 never keep the handle | No scheduler | Mostly legitimate app-lifetime ticks, but about 50 independent pollers with no shared "pause while hidden or offline". |
| `setTimeout` with a short delay as a "wait for something else" | 34 at 500 ms or under; 14 at 0 ms | | Mild. Not an epidemic. |
| `fetch` in the page with no timeout | 15 of 19 | `agent/` uses `AbortSignal.timeout` 65 times | Worth a wrapper in the page. |
| Raw DOM lookups | 40 against 894 through `$` | Yes | Good. Leave alone. |
| HTML built from strings | About 9 places, all escaped | Yes | Good. Leave alone. |
| ESLint disable comments | 0 | | Good. |

### 7. Tests

191 test files, about 1,470 cases, run by `node --test` in about 33 seconds. On this checkout, without
installed dependencies, 1,468 pass and 2 fail only because a runtime package (`qrcode`) is missing.

| Area | What the suite proves | What it cannot prove |
| --- | --- | --- |
| `agent/` (93 test files touch it) | The pure decisions: which AI, guard words, parsing, how sync rows are shaped. | That `runner.js` wires them together: its 798 lines are never loaded, only matched as text. Real browser behaviour. That every action path has a guard. |
| `main/` | File load, save and backup rules; sealing; Finance sums. | Handler registration, the sender guard, the preload matching the handlers, the window, the tray, the screen helper. No test loads Electron. |
| Page logic (77 files) | Dates, merges, repeats, kitchen, finance and health sums, the Home flow: whatever sits above the DOM line. | Drawing, event wiring, the 376 soft links between files. `lists.js`, `ideas.js`, `cal-view.js` and the Settings screens are untested. |
| Sync and encryption | Encryption round trips and known answers, settings clean-up, retry timing, a two-device field merge. | A real round trip through Supabase; conflicts under real timing. `mergeRemoteWs` is tested by cutting its text out of `sync.js`, because that file touches the page when loaded. |
| Server functions | The server browser's guards and page functions (a plain JavaScript file), the account proof, the shared encryption. | Anything in the 13 `index.ts` files: never run, never type-checked, and excluded from lint. |
| SQL | That named functions exist in the text and that each migration is mirrored in `setup.sql`. | That the SQL parses, that row-level rules deny what they should, that the stored functions behave. No database ever runs. |
| Phone | `finance-phone.js` and `update-phone.js` run with stand-ins; the phone browser's guard words. | The output of `prepare-www.js`, the native plugins, `cal-phone.js` (no test at all). |
| Whole app | Nothing. | That the app starts, a task can be added, or the Agent asks before acting. |

Two things about the style of the suite:

- **About 43 test files read a source file as text and match patterns in it.** This is how the project
  pins rules today ("this line still exists", "these two lists are still equal"). It is cheap and it
  works for what it pins, but it pins today's lines; it cannot see a new path that goes around them.
- **Lint and types.** ESLint runs in CI with the recommended set minus nine rules. There is no type
  checking of any kind. `test.yml` and `ci.yml` both run the tests on every push.

## Proposals, ranked by benefit against risk

Sizes are rough: hours, a day, several days. "Owner's decision" means the change touches sync,
encryption, stored data, or how often the user is asked for a yes, and nobody should start it without
the owner saying so.

### 1. Make the connected-apps guard fail closed

**Done since this review was written.** `classify` now refuses to call a name a read when it
says it acts (`get_or_create`, `check_out`, `show_and_delete`), no longer takes an app's "read only" hint
against the tool's own name, and asks for a yes on post, message, comment, buy and checkout. `call` checks
`allowed` once for every kind of app. What follows is the finding as it stood.

- **Problem.** `classify` in `agent/apps-mcp.js` lets the first word of a tool's name decide that it
  only reads, and its list of always-ask words has no post, message, comment, buy or checkout. Tools
  such as `check_out_order` run with no yes.
- **Change.** A word from the always-ask list anywhere in the name wins over a read-like first word. A
  write word anywhere beats "read". A server's own "read only" hint is believed only when the name
  agrees. Add the missing words. Give built-in tools an explicit class in one table instead of a class
  per branch, and check `allowed` once at the top of `call`.
- **First step.** The `classify` change and its tests, alone.
- **Kept fixed by.** A table test: a list of about 60 real and invented tool names with the class each
  must get, including every name above. A test that every built-in tool appears in the class table.
- **Risk.** Low for code. Some tools that ran freely will now wait for a yes.
- **Size.** Hours.
- **Owner's decision** on the wording list only (it changes how often the user is asked).

### 2. One source for the guard words, the yes reader and the private-address rule

**First step done since this review was written.** The phone and server guards now have `COMMIT`,
`COMMIT_WHOLE` and the search-box-only Enter rule, and `test/browser-guards-same.test.js` compares every
pattern the three files declare and runs the same buttons and fields through all three. Moving them to one
shared source is still to do. What follows is the finding as it stood.

- **Problem.** Three copies of the guard word lists, six of the private-address rule, three yes
  readers. The phone and server copies lack `COMMIT`, `COMMIT_WHOLE` and the search-box-only Enter
  rule, and the tests cannot see it.
- **Change.** A new top-level `shared/browser-guards.js` holding the word lists, the private-address
  rule, `isYes` / `isYesTo` / `answerTo` and the in-page functions, with the usual export footer. The
  page loads it by script tag; `agent/helpers.js` by `require`; `browser-proxy.js` and `web-guard.js`
  through the copy `agent-browser.js` already makes; the server through a generated
  `_shared/browser-guards.mjs`. `prepare-www.js` and the demo build copy `shared/` too. The Java host
  check gets a shared file of test cases.
- **First step.** Before moving anything: bring the phone and server guards up to the computer's rules
  (`COMMIT`, `COMMIT_WHOLE`, Enter), and replace the by-name equality tests with one that compares
  the *whole set* of guard patterns each file declares, so a rule on one side only fails. That closes
  the live gap in one small pull request.
- **Kept fixed by.** The set-equality test at first; afterwards there is one file, and a test that the
  generated server copy is not stale. A lint rule that guard-looking patterns may be declared only in
  `shared/`.
- **Risk.** Medium. These files run as separate programs and inside web pages, and the phone build
  needs the path. The first step is low risk.
- **Size.** First step: hours. Whole change: a day or two.

### 3. One gate for "may this go to a cloud AI", closed by default

- **Problem.** Six functions decide it. Home sources list what stays local, so new sources go to the
  cloud. The Locked profile is one argument away from the cloud runner.
- **Change.** (a) Turn `HOME_SRC_HOME` round: list the sources that *may* go to a cloud AI; anything
  unlisted stays local. (b) Replace `agentRow(':locked')` with a named `lockedProfile()` and make the
  general function refuse that suffix. (c) Later, one `mayGoToCloud(what)` in a shared file that the
  six functions call.
- **First step.** (a) and (b) together: two small edits and their tests.
- **Kept fixed by.** A canary test: put a marker string in a Finance fixture and a Locked fixture, call
  every function that builds a prompt for a cloud AI, and fail if the marker appears. A boundary rule
  (in the architecture test) that only `agent/local-lane.js` may import `lockedProfile`, and that no
  file that builds a cloud prompt may name `fin`.
- **Risk.** Low. (a) changes nothing for today's sources.
- **Size.** First step: hours. The single gate: a day.

### 4. A contract test for the bridge

- **Problem.** 173 functions and 151 handlers match today by care alone. A duplicate channel name is
  silently overwritten, a module left out of `main.js` is silently unregistered, and two registration
  methods bypass the sender guard.
- **Change.** No change to the bridge itself. Add checks.
- **First step.** One test file that parses `preload.js` and the `handlers` maps and fails on: a call
  with no handler, a handler with no call, a channel defined by two modules, a listener nothing sends
  to (today: `onRouteAsk`), any `ipcMain.on` or `webContents.ipc.handle` outside `main/window.js`, and
  any change to the window's three safety settings or the content policy line.
- **Kept fixed by.** Itself. Then move the screen helper's copied sender check into `main/window.js` as
  a second exported guard so there is one implementation.
- **Risk.** Very low; it is a test.
- **Size.** Hours. May belong inside the architecture test another session is adding; coordinate.

### 5. Make the page's globals known to a checker

- **Problem.** 6,939 cross-file uses and 376 `typeof` guards, with ESLint's undefined-name rule off. A
  renamed function fails at run time.
- **Change.** A script writes a manifest of which file declares which top-level name. ESLint reads it
  as the list of known globals for the page scripts and the phone scripts, and the undefined-name rule
  goes back on. A test fails when the manifest is stale.
- **First step.** Exactly that, as one pull request. No run-time change.
- **Kept fixed by.** The lint rule and the staleness test. Follow with a ratchet test on the measured
  numbers: dependencies on later files may not rise above 128; the 61 files outside the loop may not
  join it; no new file may write `state.tasks` directly.
- **Risk.** Low. The first run may surface real undefined names; those are bugs worth finding.
- **Size.** Hours to a day. Best landed after the file-splitting sessions merge, since they change
  which file owns which name. Coordinate with the ESLint session.

### 6. Work out the yes once, and list what an Agent answer may carry

- **Problem.** `tasks.length === 1 && saidYes(tasks[0])` is written six times in `runner.js`. The
  fields of an Agent's answer that the app acts on are cleaned one by one with no list.
- **Change.** One `approvalFor(tasks)` returning a small frozen object (yes or no, the sites, the
  addresses, the apps), passed to the mail tools, the app tools and the browser. One table of answer
  fields with the cleaner for each; unknown fields are dropped. One table of tool servers a run may
  start, so adding one is a visible edit to a list a test reads.
- **First step.** `approvalFor` and the six call sites, behaviour unchanged.
- **Kept fixed by.** A lint rule that `saidYes` is called only inside `approvalFor`. A test that every
  `mcp__` name `runClaudeOnce` allows is in the table, and that every answer field acted on is in the
  field table.
- **Risk.** Low to medium; `runner.js` has no direct tests, so add them with the change.
- **Size.** A day.

### 7. A `shared/` folder for the code both sides already share

- **Problem.** 12 Node files load page files from `renderer/js/`. The practice is sound; the location
  contradicts the layout rule that main and page share only a shared folder.
- **Change.** Move the files that are pure and loaded from both sides (`finance-core`, `finance-bills`,
  `finance-insights`, `finance-ebt`, `finance-sync`, `finance-costs`, `finance-statements`,
  `home-sources`, `home-ask`, `phone-ai`, `pantry-photo`, `meal-ideas`, `screen-time`, `field-merge`,
  `task-fields`, and both `util.js` files merged into one) to `shared/`. Moves only.
- **First step.** Create `shared/`, teach `prepare-www.js` and the demo build to copy it, and move one
  file (`home-sources.js`) to prove the path on computer and phone.
- **Kept fixed by.** The boundary test: `main/`, `agent/` and `renderer/` may import from `shared/` and
  not from each other; files in `shared/` may not touch `document`, `window`, `localStorage` or
  `require('electron')`.
- **Risk.** Low for the code, medium for the phone build path; check on a real phone build.
- **Size.** A day, in several small pull requests. After the file-splitting sessions.

### 8. One owner for the task list in memory

- **Problem.** 21 files push tasks directly, 10 write deletion markers by hand, about 35 places build a
  task, and there is no definition of a task.
- **Change.** A small `task-store.js`: `newTask(fields)`, `addTask`, `removeTask` (which always leaves
  the marker), `setStatus`, `replaceTasks`. Feature files call these. `newTask` is also the single
  description of a task's fields, replacing the three partial lists.
- **First step.** `newTask` and `removeTask` only, used in the files that hand-build tasks today
  (`bill-reminders.js`, `calendars.js`, `family.js`, `goals.js`, `local-sites.js`), with a ratchet.
- **Kept fixed by.** A ratchet test counting direct `state.tasks.push`, `state.tasks =` and
  `state.tombstones.push` outside the store file; the count may only fall.
- **Risk.** Medium. Every change here touches what gets saved and synced.
- **Size.** Several days, staged.
- **Owner's decision needed** before anyone starts: it touches stored data.

### 9. One adapter between features and the platform

- **Problem.** 122 "is the bridge there?" checks in 47 files, and five differently shaped phone
  stand-ins.
- **Change.** One `platform.js` that picks, once, between the computer's object and the phone's for
  each capability (calendar, finance, AI, browser, updates), generalising `calApi` and `finNative`.
  Feature files ask the adapter "can this device do X" instead of testing for the bridge.
- **First step.** The adapter file with the two existing adapters moved into it, nothing else changed.
- **Kept fixed by.** A lint rule against bare `window.desktop` and `window.Capacitor` outside
  `platform.js`, introduced as a ratchet (the count may only fall).
- **Risk.** Low per step; it is long.
- **Size.** Several days, one feature per pull request.

### 10. Small shared helpers, with lint rules that send people to them

- **Problem.** 578 empty catches, 216 raw localStorage calls, 21 inline sleeps, 11 hand debounces, 12
  retry loops, 90 hand-built dates.
- **Change.** In `renderer/js/util.js` and `agent/util.js`: `quiet(fn)` for "this may fail and that is
  fine" (so an empty `catch` becomes a statement of intent and the lint rule can come back on for the
  rest), `lsGet(key, fallback)` / `lsSet`, `sleep`, `debounce`, `retry`. A list of localStorage key
  names in one file.
- **First step.** A lint rule banning `toISOString().slice(0, 10)` in favour of `dayKey`, with the 13
  places fixed and the two suspected day-off cases checked. It is the only one of these that may be
  hiding a bug.
- **Kept fixed by.** Lint rules with a ratchet: no new empty `catch`, no new raw `localStorage`, no
  hand-built date key. Existing uses are counted and may only fall.
- **Risk.** Very low.
- **Size.** Hours each. Do not convert the existing 578 in one go; let the ratchet and normal work
  drain them.

### 11. Tests where there are none and the cost of a miss is high

- **`mobile/cal-phone.js`:** a test that runs the real file with stand-ins, as `finance-phone` has, and
  checks that it and `agent/calendars.js` give the same events and the same ids for the same calendar
  file. Hours.
- **Server functions:** type-check the `index.ts` files in CI (`deno check`), and lint them. Hours,
  plus whatever the first run finds.
- **SQL:** run `setup.sql` against a real Postgres in CI and test that one account cannot read
  another's rows and that the stored functions refuse a wrong key. A day. This is the largest
  unproven area that guards other people's data.
- **`agent/runner.js`:** make `runClaudeOnce` build its argument list in a pure function and test the
  list directly, instead of matching the file's text. Hours; pairs with proposal 6.
- **One start-up test:** launch the app with a throwaway data folder, add a task, quit, and check the
  file. The screenshot script another session is adding may already give most of this.

### 12. Tidy the bridge's names

- **Problem.** Mixed verb styles, misfiled prefixes, two event-delete calls with opposite argument
  order, three link openers, one dead listener, listeners that cannot be removed.
- **Change.** Remove `onRouteAsk`. Give every `on...` a remover. Fold `gcal:open-url` into the window's
  own link handling. Make the two delete calls take arguments in the same order. Pick one verb style
  for new channels.
- **Kept fixed by.** The contract test from proposal 4, with a naming check for new channels only.
- **Risk.** Low, but touches many call sites for little gain; do it opportunistically, not as a
  project. Do not rename the existing 153 channels.
- **Size.** Hours for the removals; the rest as files are touched.

### 13. Invert `core.js` so it stops naming later files

- **Problem.** `persist` and `renderActive` in `core.js` call ten later files by name, which is what
  ties 71 files into one loop.
- **Change.** Features register "draw me" and "after a save" callbacks with `core.js`; `core.js` calls
  the registered ones.
- **Kept fixed by.** The ratchet from proposal 5 (later-file dependencies may only fall), and a rule
  that `core.js` uses no name from another page file.
- **Risk.** Medium: start-up order and the save path.
- **Size.** A day or two.
- **Owner's decision needed**: it is on the path that saves data.

### Needs the owner's decision before anyone starts

These touch sync, encryption or stored data. They are listed so the decision can be made, not as work
to pick up.

| Item | The question |
| --- | --- |
| The sync key in plain localStorage on a phone | Move it to the phone's key store, as AI keys already are? |
| `finance.ebtCopy` and `finStockAvgCost` in plain localStorage | Keep, seal, or move into the vault? |
| `sync:save-cfg` writes any object the page sends | Validate the shape in main? |
| `gcal:get-cfg` returns the client secret; `live:relay` returns a secret derived from the sync key | Narrow what the page receives? |
| Sealing by field name (`SECRET_KEYS`) | Move secrets under one settings section that is always sealed, so a new secret cannot be saved in plain text by picking a new name? This changes the settings file's layout. |
| One registry for sync names (list prefixes, side-row suffixes, key derivation) shared by page, `agent/` and the server | Worth doing before a fifth list is ever added; it touches every sync path. |
| The stored document's unread `v: 1` | Have the loader read it, so a future incompatible change has something to switch on? |
| `main/gcal-sync.js` writing the tasks file | Send the event ids to the page and let the one writer save them? |
| The Locked profile row is written without compare-and-swap **(inferred)** | Two devices editing at once would lose one edit. Use the same edit loop as other rows? |
| Proposals 8 and 13 | As marked above. |

### Not recommended

- **A full move to ES modules, or adding a bundler.** Several weeks, three consumers to keep working,
  and most of the benefit comes from proposal 5.
- **Rewriting globals as a namespace object** (`App.core.touch`). Nearly 7,000 edits of pure churn that
  agents would then half-copy.
- **Renaming existing bridge channels** for consistency.
- **Converting all 578 empty catches at once.**
- **Merging the Node and Java encryption ports** into the JavaScript one. They are held by known-answer
  tests, which is the right tool.

## The five things to do first, in order

1. **Make the connected-apps guard fail closed** (proposal 1; done since this review was written). `classify` in
   `agent/apps-mcp.js`: an always-ask word anywhere in a tool's name wins; add post, message, comment,
   buy and checkout. Hours. It closes a live way to act without a yes.
2. **Bring the phone and server browser guards up to the computer's rules, and test the whole set**
   (proposal 2, first step; done since this review was written). Add `COMMIT`, `COMMIT_WHOLE` and the search-box-only Enter rule to
   `phone-browser.js` and `server-browser.mjs`; change the equality tests to compare every guard
   pattern each file declares. Hours. It closes the second live gap and stops the next one.
3. **Close the cloud gate by default** (proposal 3, first step). Turn `HOME_SRC_HOME` into a list of
   what may go to a cloud AI; give the Locked profile its own reader that only the local model's code
   may import; add the canary test. Hours.
4. **Add the bridge contract test** (proposal 4). Preload and handlers match, no duplicate channel, no
   registration that skips the sender guard, window settings pinned. Hours, no behaviour change.
5. **Generate the globals manifest and switch the undefined-name rule back on for the page**
   (proposal 5). Hours to a day, once the file-splitting work has merged.

After those: work out the yes once in `runner.js` (proposal 6), then the `shared/` folder (proposal 7),
which makes the single guard source in proposal 2 a natural next move.
