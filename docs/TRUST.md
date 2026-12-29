# Five questions to ask before you trust Romulus

Anyone weighing up an app that lets an AI browse, fill forms and buy things should ask these five questions. This page answers each one plainly: what the app does, where that is enforced in the code, and where the limits are. [SECURITY.md](../SECURITY.md) is the full reference (what is stored where, what leaves the computer, known limits); this page is the shorter read.

Nobody outside the project has audited this app: these answers come from the author's own review of the code, and the installers are not code-signed yet (both are under Known limits in SECURITY.md).

Written against v1.3.87. If something here no longer matches the code, the code is right and this page is a bug: please open an issue.

| Question | Short answer |
|---|---|
| [How are keys and tokens stored?](#1-how-are-api-keys-and-sign-in-tokens-stored) | Encrypted by the operating system, on the computer where you entered them. Never synced, never shown to the page, never handed to the browser the AI drives. |
| [Does browser automation work with MFA?](#2-does-the-browser-work-on-sites-that-need-mfa) | The Agent never types a password or a code. You sign in once in its browser and it stays signed in; when a site asks again, the task stops and hands you the page. |
| [How much of my computer does it get?](#3-how-much-of-the-computer-does-the-agent-get) | No shell, no file writing, no reading outside one work folder. One feature (the screen helper's "Do it") uses your mouse and keyboard, and only while you watch. |
| [Are local models good enough?](#4-are-local-models-good-enough-for-complex-tasks) | For writing, lookups and forms, yes, slowly. For tricky sites and long shopping runs, a cloud AI is better, and the routing reflects that. |
| [Does approval cover everything that matters?](#5-does-the-approval-step-cover-every-consequential-action) | Every route by which the Agent can act has its own check in code. The checks read button names and page addresses, so they are strong, not perfect. The gaps are listed below. |

## 1. How are API keys and sign-in tokens stored?

**On a computer.** Keys, sign-in tokens, connected-app tokens, private calendar links and the sync key live in `config.json` in the app's data folder (`%APPDATA%\Romulus` on Windows). Each secret is encrypted with the operating system's own encryption before it is written: DPAPI on Windows, Keychain on macOS, the keyring on Linux. A copy of the file is useless on another computer or under another user account. The code is `main/store.js`.

**On a Linux box that runs the local model for your other devices.** It starts with nobody signed in, so it cannot count on a keyring. There the secrets are sealed with AES-256-GCM under a key the app keeps in `config.key` next to `config.json`, readable by that user only. That protects against a copied `config.json`, not against someone who can read that user's whole folder.

**On the phone.** Calendar sign-in tokens and links are sealed under an Android Keystore key and left out of backups. The sync key sits in the app's private storage, also left out of backups.

**What never happens to a key:**

- It is never synced. Each device holds only what you entered on that device.
- The page (the part of the app that draws the screen) never receives one. It is told whether something is connected, nothing more.
- The browser the AI drives never receives one. The launcher strips anything that looks like a key, token or password from the environment before it starts Chrome (`childEnv` in `agent/browser-proxy.js`), and that browser can only open web addresses, so it cannot open `config.json` as a file.
- Mail and app tokens are not placed in an AI's own settings. For a run that needs them they are written to a file of their own, which is emptied when the run ends (`agent/apps-mcp.js`, `agent/mail-mcp.js`).

**Plans you sign in to (Claude, ChatGPT).** Those sign-ins are kept by Anthropic's and OpenAI's own command-line tools in their own folders. Romulus checks whether you are signed in; it does not read or copy the tokens.

**Romulus cloud (the optional paid server Agent).** It runs on the server's own AI key, a secret set in the server's dashboard that is not in this repository, a table or the app. Your keys are not sent there.

**Limits.** Operating-system encryption protects a file at rest. It does not protect against other software running as you, or someone at your unlocked computer: either can ask the operating system to decrypt, the same as for a browser's saved passwords. The Agent's browser profile (its cookies) is an ordinary Chrome profile in the data folder.

## 2. Does the browser work on sites that need MFA?

It works because the Agent does not try to get past MFA. You do that part, once, and the sign-in is kept.

**How it works.**

- The Agent has its own Chrome profile, separate from your everyday browser. You sign in to a site there yourself (the live view on the Agent tab), tick "stay signed in", and later tasks reuse that session.
- The Agent never types a password, PIN, one-time code or authenticator code. The browser launcher refuses to type into any field labelled that way, whatever the AI or the page says (`SECRET` in `agent/browser-proxy.js`).
- It never solves a CAPTCHA or other robot check. The prompts say to stop and ask.
- It never signs out of a site, even after a yes, because only you can sign back in.
- When a local-model task lands on a sign-in page, a code prompt or a robot check, the app recognises it (`wallKind` in `agent/signin-watch.js`), stops the task, and puts that browser live at the top of your list, on any of your computers, so you can do the step and press "Done, try again". It also adds a to-do ("Sign in to ... on the local model's computer").
- Once a day the app opens the school sites it knows about in a background tab to see whether they still land signed in, so an expired session is caught before a task needs it.

**What to expect.**

- A site that keeps you signed in for weeks needs you once. A site that asks for a code on every visit needs you every time, and tasks there will stop and wait.
- Some sites detect automated browsers and show robot checks more often. Those tasks end with "I could not get in" rather than a workaround.
- A sign-in tied to one device (a passkey on your phone, a work laptop certificate) may not be usable in the Agent's browser at all.
- The wall detection reads page text and addresses. An unusual sign-in page can be missed, in which case the task fails with a note instead of a tidy hand-off. Nothing is typed either way.

## 3. How much of the computer does the Agent get?

There are four ways the Agent touches things, each with its own limits.

**A cloud AI working a task.**

| AI | What it is given | What is switched off |
|---|---|---|
| Claude (through Claude Code) | Web search, page reading, the agent browser, and reading two folders inside its work folder (your attachments for that task, the skills) | Shell, PowerShell, writing and editing files, notebooks, your own Claude connectors. Finance's files are denied by name as well. (`agent/runner.js`) |
| ChatGPT (through Codex) | Web search and the agent browser | Its shell, apps, plugins, own browser and sub-agents. The sandbox is read-only and the work folder is empty. (`agent/providers.js`) |
| Gemini and the API-only AIs | Web search and the agent browser, with mail pages closed | Everything else: they only have the tools the app hands them |

No cloud AI gets a shell or can change a file on your computer.

**The agent browser.** A separate Chrome profile driven through a launcher that checks every call (`agent/browser-proxy.js`, tested in `test/browser-guard.test.js`):

- Web addresses only. `file://`, `chrome://`, `javascript:`, this computer (`localhost`) and your home network are refused, so a page cannot talk the AI into reading local files, the router or the mini PC.
- A fixed list of tools: read, click, type, fill, tabs, screenshot. Running script in a page, raw network requests and installing anything are refused.
- Uploads only from "Files for forms" (the resume you added in Settings). Any other path is refused.
- Shopping runs are kept to the stores and the task's own links.
- Once a run has seen your mail it cannot open other sites or type outside mail, so a web page cannot ask for your inbox to be carried off.

**The local model.** It gets web search, page reading, a search over what the app already knows (your lists, preferences, calendar, Locked profile), and a browser in locked mode: only the task's links and the sites you allow, with final buttons and Enter refused until your yes. Finance is readable to it only while unlocked, and only in runs with no web access.

**The screen helper's "Do it" (Windows only).** This is the one feature with reach over the whole PC, so it is the one to understand before using:

- It moves your mouse and types on your keyboard, one step at a time, from a screenshot of one screen. Each screenshot goes to the AI you chose for the helper (cloud, or your local model).
- It runs only when you press "Do it", for at most 40 steps, and the shortcut or Stop ends it at once.
- If the Finance tab is on screen, no picture is taken and the run ends.
- It refuses to type anything that looks like a card or account number.
- A step whose stated reason is to send, buy, pay, book, delete, post or sign waits for your yes in code (`finalStep` in `agent/pc-control.js`).
- The limit, stated plainly: a click is only a pair of coordinates. The app goes by the AI's own description of the step, so this check catches an AI that forgot to ask, not one that misdescribes what it is doing. Watch it work, and do not use it with anything on screen that you would not show that AI.

**Connected apps (Notion, Todoist, Zapier and so on).** Reading always works. Making and editing things works only if you ticked "may make changes without asking" for that app. Delete, send, pay, publish and run need a yes on that task, and for apps marked final (Zapier, Stripe, databases) every change does (`agent/apps-mcp.js`).

## 4. Are local models good enough for complex tasks?

For part of the work, yes. For the hardest part, no, and the app is built around that instead of pretending otherwise.

**What a local model does well here.** Drafting and rewriting, lookups and comparisons, filling forms from your Locked profile, coursework reading, money questions answered from Finance. A 30B mixture-of-experts model on a 32 GB box with no graphics card does these well enough; an 8B model on 16 GB handles the simpler ones.

**What it does badly.** Long browser tasks on awkward sites. On a CPU each click takes about 30 to 60 seconds, so a long form is 10 to 20 minutes in the background, and a small model loses its place more often than a frontier cloud model. Multi-store shopping and anything needing judgement across many pages goes better on a cloud AI.

**How the app deals with it.**

- Routing ("auto") sends writing and forms to the local model, and the open web, shopping and the inbox to a cloud AI. You can change the rules or move one task by hand (`agent/routing.js`).
- Tasks with private words (bank, medical, password, and the list is yours to edit) always stay local, even if that is slower. This is the trade: privacy over speed, for those tasks only.
- Form mode asks the model for a whole page of answers in one go instead of field by field, which is what makes forms practical on a CPU (`agent/form-mode.js`).
- A local task that gets stuck says why and shows you its screen. It does not quietly hand private work to a cloud AI.
- If the local box is off, its tasks wait, and anything a cloud AI is allowed to do can be switched over from the task.
- The same approval locks apply to it as to the cloud AIs, in the same code.

**You do not need one.** Without a local model the app still works; the Locked profile and Finance questions are simply not available to the Agent, because no cloud AI is ever given them. Setup and sizing are in [second-machine.md](second-machine.md).

## 5. Does the approval step cover every consequential action?

The rule: the Agent never buys, sends, submits, books or deletes without a yes from you, on that task, to the thing it just described. The rule is enforced where the action happens, not only in the prompt, so a page or email that tells the AI to ignore it gets a refusal from code.

**Where each kind of action is checked.**

| The Agent wants to | What stops it without your yes | Code |
|---|---|---|
| Click an order, pay, book or reserve button | Refused by the button's name, in English, German, Spanish and French | `BUY` in `agent/browser-proxy.js` |
| Submit a form or application | Refused by the button's name | `SUBMIT` |
| Send, delete, post, publish, transfer, donate, sign up, cancel or pause a subscription | Refused by the button's name | `CLOUD_FINAL`, and the wider `FINAL` list for the local model |
| Let an app or a device into an account, or change its sign-in, keys or billing | Every button on such a page waits, except the ones that only leave or look around; the page is known by its address | `agent/page-rules.js` |
| Open an address that acts by itself (a one-click unsubscribe, delete, cancel or confirm link) | Refused, typed or behind a link | `actsByItself` in `agent/page-rules.js` |
| Press Enter (or Space) to do any of the above | Refused on checkout, payment, application, contact, compose, booking and similar pages, in message and comment boxes, and on any page whose address cannot be read. For the local model, Enter is refused everywhere | `pressesEnter`, `CHECKOUT`, `SENDS_ON_ENTER` |
| Use Amazon's one-tap "Buy Now" | Refused even after a yes, because it skips the review page you agreed to | `buyRefusal` |
| Type a card number, PIN, password or code | Refused always, yes or no | `SECRET` |
| Send, reply, forward or trash mail through the mail tools | Refused; reading, drafts, labels and archive are allowed | `agent/mail-mcp.js` |
| Send an email it wrote for you | It cannot: the email appears as a card and you press Send | `agent/mail-send.js` |
| Delete, send, pay, publish or run something in a connected app | Refused | `agent/apps-mcp.js` |
| Take a final step with your mouse and keyboard | Asks first, by the step's stated reason | `agent/pc-control.js` |

**What a yes is worth.**

- It counts only when your latest reply on that task is a yes to the Agent's ask.
- It is tied to the sites the ask was about. The order button is unlocked there and nowhere else.
- It is used up by the first final step that goes through. A second order, or a "send" after it, needs a new yes, even if another AI takes over the run.
- It never covers typing a card or a code, signing out, or "Buy Now".

**The record.** Every final click, Enter on a checkout page, mail page opened and file uploaded is written to a log you can read in Settings under "What the Agent did". Page contents and typed text are not logged.

**Where the cover is thinner.** These are real, and worth knowing:

- **The checks read names.** A final button with a vague name ("Continue", "Next") on a page whose address says nothing can get through; an icon with no label waits at a checkout. The prompts tell every AI to stop before final steps anyway, so this takes both a badly labelled button and an AI that did not follow its instructions, but it is a gap.
- **Other languages.** Button names are covered in four languages. A store in another language relies on the page address check and the prompt.
- **Not everything is "final".** Adding to a cart, saving a draft, labelling or archiving mail, and filling a form up to the last button happen without asking. Those can be undone, which is why they are allowed, but they are changes.
- **"Do it" goes by the AI's own description** of a step, as described in section 3.
- **Claude's inbox runs** can use other connectors you have allowed in your own Claude Code settings: Romulus denies the ones it knows about, not ones it cannot see.
- **Anyone holding your sync key** can answer on a task as you. The key is the password to the list.

If you find a way to make the Agent take a final step without a yes, that is a security bug. Report it privately with the "Report a vulnerability" button on the repository's Security tab.
