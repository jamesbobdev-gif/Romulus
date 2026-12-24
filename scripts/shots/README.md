# npm run shots

Opens the real app, visits every tab, and saves a picture of each in `shots/` (git-ignored). Use it to prove a
change to the page with something a reviewer can look at, and as a smoke check: it exits 1 when a tab does not
draw, the page reports an error there, or the thing the feature map says must be showing is missing.

```bash
npm run shots
```

```bash
npm run shots -- --tab kitchen --size phone
```

```bash
npm run shots -- --tab list --do "type #newTitle Buy oat milk tomorrow" --do "key Enter" --do "shot added" --do "click #settingsBtn"
```

## What runs

The real thing: Electron, `main.js`, `preload.js` and `renderer/index.html`, unchanged. Nothing is stubbed.
`scripts/shots/electron-main.js` starts the app shut in, and `scripts/shots.js` drives the page over the
Chrome DevTools Protocol (clicks, typing, pictures). On Linux with no screen it runs under `xvfb-run`.

Shut in means:

- every folder the app is handed (user data, app data, documents, downloads, home) is a throwaway folder made
  for the run and deleted after it; your own tasks file, config and keys are never read or written;
- the network is off: the app's main process can only connect to this computer, the page resolves no host
  name, and the app can start no other program (so no command-line AI either). The run prints what the app
  tried to reach;
- sync and every key are unset, the Agent's runner is off, and no example Agent task is waiting to run.

## The data

`scripts/shots/seed.js` writes a tasks file with made-up to-dos on every list, a Notes board, Hours, Health and
a Kitchen. `--empty` starts a new install instead. Finance, Group, Screen time, the calendars and the Apps page
show what they show before anything is set up.

## Options

| Option | What it does |
| --- | --- |
| `--tab <id>` | One feature only: its id, or the tab's name. Repeat for more. `--list` prints them all |
| `--size phone` | 390x844 with touch. Also `computer` (1280x860, the default) or `WIDTHxHEIGHT` |
| `--do "<step>"` | A step on each chosen tab before its picture. Repeat for more, in order |
| `--steps file.json` | The same steps from a file: a JSON list of step lines |
| `--empty` | A new install, no example data |
| `--full` | The whole page, not only what fits the window |
| `--scale 2` | Sharper pictures |
| `--motion` | Leave animations on (off by default, so no picture is taken mid-fade) |
| `--out <folder>` | Where the pictures go (default `shots/`) |
| `--keep` | Leave the app open afterwards and print its DevTools port, to drive it by hand |

Steps:

| Step | What it does |
| --- | --- |
| `click <selector>` | A real mouse click in the middle of the first match |
| `type <selector> <text>` | Click it, then type. A selector with spaces goes in quotes: `type ".cmd-box input" milk` |
| `key <key>` | `Enter`, `Escape`, `Tab`, `Backspace`, the arrow keys, one character, or a chord like `Control+k` |
| `wait <ms>` or `wait <selector>` | A pause, or until the selector is showing |
| `js <expression>` | Run in the page: its own functions and `state` are there |
| `shot <name>` | An extra picture right now, saved as `<tab>-<name>.png` |

Pictures are named `<id>.png`, or `<id>-phone.png` at another size. `report.json` beside them lists every
feature, its problems, and what the app tried to reach.

## The feature map

`scripts/shots/feature-map.json` lists every tab and the screens that are not tabs (Settings, an open to-do, the
command bar, Plan your day): how to get there and one selector that must be showing. The tabs themselves are
read from the tab bar in `renderer/index.html`, and `test/shots.test.js` fails when the page has a tab the map
does not list, so a new tab needs one line there.

## In CI

The `shots` job in `.github/workflows/ci.yml` runs it on every push and pull request, at computer and phone
size, and keeps the pictures with the run as the `shots` artifact for two weeks.

## What it cannot show

- The phone app. `--size phone` is the computer build in a phone-sized window: the layout is the phone's, but
  the native plugins (notifications, health, the phone's calendar, the in-app browser) and the code that runs
  only without `window.desktop` are not there.
- Anything that needs an account, a key or the network: a synced list, a connected calendar, an AI's answer,
  an Agent run, product pictures.
- Finance past its set-up screen.
- The tray, the system title bar and notifications: the picture is the page.
