# Romulus privacy policy

Last updated: 24 December 2026

Romulus is a task list with an AI agent, for Windows, macOS, Linux and Android. It is open source, and this
policy covers every build of it: the installers on the releases page, the Android app on Google Play, and
the Windows app in the Microsoft Store.

**The short version: your lists are locked on your device before they sync, so the people who make Romulus can't
read them.** You don't sign up with a name or an email, and there are no ads and no analytics or telemetry in the app
(the website keeps a small count, below). Sync is on from the first start: it goes through the Romulus server unless
you choose your own or turn it off, and the key that opens your lists stays on your devices, with one exception when
you delete your account (see "Deleting your data").

A few things do reach the Romulus server in a form its developer could read, each only when you use that feature: an
AI reply you report, an email address you give for links or a waitlist, what you type in the website's survey, a task
you send to Romulus cloud (read while it is answered) and a task you set to run there while your devices are off.
Each is explained below. Everything else that leaves your device goes to services *you* connect, under your own
accounts and keys, or to the public lookups in the table below.

## What stays on your device

- Your tasks and lists, settings, API keys and sign-in tokens. On a computer, the tasks file, keys and tokens
  are encrypted with the operating system's own encryption (DPAPI, Keychain or the Linux keyring).
- Finance (bank data and receipts): encrypted with AES-256-GCM under a passphrase that is never saved, and on
  a phone under a key released only by your fingerprint. It is never sent to a cloud AI. When sync is on, the
  SimpleFIN access link and a copy of your Finance data (accounts, history, your fixed and variable marks, EBT
  settings, purchases read from email) are kept in your sync storage so all your own devices show the same
  thing. Both are encrypted on the device, before they leave it, under a key made from that same passphrase,
  which never leaves the device you type it on. The sync server holds only ciphertext it cannot open.
- The Locked profile (resume, address, ID numbers for forms): read only by a local AI model you run yourself.
- "Hey Romulus" on Android listens for its wake word entirely on the phone, only while the screen is on. No
  audio is recorded or sent anywhere. The speech model is downloaded once from alphacephei.com.
- Health and Screen time, when you turn them on: see "Health" and "Screen time" below.

## Health

When you turn on Health on a phone (Settings → Health, or Connect on the Health tab), Romulus asks the phone's health
store, which is Health Connect on Android and Apple Health (HealthKit) on an iPhone, for the kinds of data below. You
choose which to allow on the store's own screen. It reads only; it never writes to either.

- **Steps, exercise and sleep**: totals for each day and, for each workout, its type, name, time, length, distance,
  calories, and sets and reps where your other apps recorded them.
- **Weight, resting heart rate, active calories, distance, and food** (calories, protein, carbs and fat logged in
  other apps).
- **Which app or device** each number came from, such as a watch.

It uses them to show the Health tab, to tick off tasks with a health goal, such as "Walk 8,000 steps", and to fit the
Food plan and grocery orders to you.

- **What is kept**: one entry per day, for the last 60 days, on your devices. The single readings behind a day's
  numbers (each walk's steps, each night's stages) are not kept.
- **Sync**: when device sync is on, the daily entries go to your other devices, so a computer can show them and tick
  tasks off too. They are always encrypted on the phone first, so the sync server can't read them.
- **An AI gets health data only if you allow it.** Romulus asks once, in the app, and says what goes where. Until you
  say yes, none of it is sent to a cloud AI. Change it any time on the Health tab, under Food plan ("Let my AI use my
  health data"); your answer reaches your other devices through sync, the next time each one connects.
- **If you allow it, your weight and Food plan go to the Agent's AI** when it works on a grocery or meal-plan task, and
  your Food plan when it suggests meals in the Kitchen, so it can work out amounts. That is the AI you chose, which may
  be a cloud service. The weight is the one you typed or the newest one your phone's health store has.
- **Questions you ask on Home** ("how did I sleep this week"): your own model, on your own computer, reads the last
  eight days to answer. A cloud AI reads them only if you allowed it as above and also choose "Everything: the quickest
  AI" under Settings, Agent, Home answers.
- No other AI or service gets your health data from Romulus. It is never sold, and never used for ads or marketing.
- **To stop**: turning Health off stops the reading. Health Connect's own settings, or on an iPhone the Health app
  under Sharing → Apps → Romulus, take the permission back. Entries already kept drop off after 60 days, and
  uninstalling removes what is on that device.

Romulus's use of Health Connect data follows the
[Health Connect Permissions policy](https://support.google.com/googleplay/android-developer/answer/12991134),
including its limited use requirements. Apple Health data is used only for the health and food features above.

## Screen time

Off until you turn it on in the Screen time tab, on each device. On a Windows PC or a Mac it notes which program is in
front while you are at the keyboard; on Android it reads the phone's own app-usage record.

- **What is kept**: a kind ("School", "Watching") and a short name ("Canvas") for each quarter hour, for three weeks,
  then a total per day for up to two years. A window's title is not kept or synced. Password managers, banks, sign-in
  pages and private browser windows are written down only as "Private".
- **Sync**: when device sync is on, the record goes to your other devices, always encrypted first, so the sync server
  can't read it.
- **AI**: when a name isn't enough, a model you run yourself may be asked about the window's title and, only if you
  switch that on, a small picture of that one window, which is dropped after the question. Never a cloud AI.
- "Delete everything" in the tab removes the record from all your devices.

## What leaves your device, and where it goes

Device sync and the update check are on from the start, and you can turn sync off in Settings → Device sync. The rest
happens only when you use the feature or connect the service:

| Feature | What is sent | Where |
|---|---|---|
| Device sync | Your lists, end-to-end encrypted on your device before they are sent | The Romulus server (a Supabase project run by the Romulus developer), or your own Supabase project if you choose one in Settings → Device sync. Only devices with your sync key can read your lists; the Romulus server can't. (Lists kept on your own project since before encryption was added stay readable there until you press "Encrypt my lists end to end".) See "The Romulus server" below. |
| Photos and files you add to a task | The photo or file, encrypted on your device before it is sent | The sync server, under a random name in a folder named by a hash of your key. Only devices that can read the task hold the key to open it. Kept until you remove it or the task, and counted toward your space. |
| Photos sent to the Agent, and files the Agent downloads | The photo or file, encrypted on your device before it is sent | The sync server, in a folder named by a hash of your key. Only your devices can open them. The computer that runs the task does, and gives the photo to the AI doing the task, which may be a cloud service. They are deleted once they are 30 days old, at the next clean-up; a Romulus computer asks the server for one about once a day, so it can be later when none is on. |
| Reporting an AI reply ("Report" under a reply) | That one reply's text (up to 6,000 characters), which AI wrote it and the reason you pick | The Romulus server, where the developer can read it. See "Reported AI replies" below. |
| Notifications on your phone | A notification address for that phone, and the task's title and note, encrypted on your device | The Romulus server passes it to Google (Firebase Cloud Messaging) or Apple (its push service), which deliver it. None of them can read the words; your phone opens them. |
| Messaging the Agent from Telegram, Discord or Slack | Your messages to the bot, and its answers | That service, straight from your computer. The Romulus server is not involved. |
| Messaging the Agent from WhatsApp | Your messages to your own Romulus number, and its answers | Meta (WhatsApp). Meta can only deliver to a web address, so each message passes through the Romulus server, which reads it for a moment to encrypt it for your computer and then keeps only the encrypted copy until your computer picks it up. |
| Apps you connect (such as Notion, Todoist, Shopify, Spotify or Zapier) | What a task needs from or for that app | That app, after you sign in. What it answers is also read by the AI doing the task. |
| Paying with Link | The store, the items and the total | Stripe's Link, where you approve the amount. The one-time card it gives is typed into the store's page by the app and isn't shown to the AI. |
| Email me links (Settings → Device sync) | Your email address, and for each link you choose on an Agent task its name, web address, price and picture | The Romulus server keeps the address with your account, readable by the Romulus developer, and sends the code and your links through Resend, which delivers them under its own privacy policy. Mail only goes to an address you confirmed with a code. "Stop emailing me" or deleting your account removes the address. |
| The paid plans (computers only) | Payment details, entered on Stripe's own page | Stripe, which handles the payment under its own privacy policy. The Romulus server learns only that your account paid, and Stripe's customer and subscription ids. |
| AI chat and the Agent | The text of a task, its conversation, and the pages the Agent reads for it | The AI service you connected and chose for that task (Anthropic Claude, Google Gemini, OpenAI ChatGPT, OpenRouter, xAI Grok, Groq or NVIDIA), or a model on your own computer. Tasks containing words you mark private go only to your own model. Each service handles that data under its own privacy policy. |
| Calendars | Read-only access to your calendar list and events | Google or Microsoft, after you sign in. Events are shown in Romulus and are not sent anywhere else. |
| Gmail and Outlook (receipts, dates, Agent inbox tasks) | Reading messages; for Agent inbox tasks also drafts, labels, archive and read/unread, and, after your yes, sending and moving to the trash | Google or Microsoft, after you sign in. Receipt emails are read by your local model only, never a cloud AI; without one they aren't read. Dates, the morning look-ahead and email triggers are read by your local model first when you have one, and by the first cloud AI in your order (Settings → AI connections) only when it doesn't answer; "Keep email on my own computer" (Settings → Calendar & email) stops that. When the local model is on another of your computers, the emails to read go to it through your sync storage, encrypted before they leave, and are taken out again once answered. Romulus never sends or trashes mail without your yes. |
| Talking to add a task (a phone) | Your speech | Your phone's built-in speech recognition service (usually Google on Android, Apple on an iPhone), which may process it online. |
| Stock prices, maps, place search | The ticker or place name | Yahoo Finance, OpenStreetMap Nominatim, Esri. |
| Bank connections | What SimpleFIN needs to fetch your transactions | SimpleFIN Bridge, with the access you grant there. |
| Update check (computers, and the Android app from the releases page) | An ordinary web request, which includes your IP address | GitHub, to see whether a newer version exists. The Google Play and Microsoft Store builds leave updates to their store. |

Romulus's use of information received from Google APIs follows the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including its Limited Use requirements.

## The website

The download page ([getromulus.app](https://getromulus.app/)) keeps a
private tally of what visitors do: how many times a day the page was opened and each button used (a download,
a plan, the source link), and, when you arrive from a poster's QR code, which poster it was and the answers you tap in its short survey (each answer is one more tick on that answer's count; nothing links your answers to each other or to you). If you type something in the survey's write-in box, that text is kept with the poster's name and the day, and nothing else, for a year. If you are on Android and leave your email, it is kept with the poster's name and the day, only to invite you to the Google Play test, and the developer deletes it once Romulus is public on Google Play. On an iPhone, an email you leave is kept the same way, only to tell you when the iPhone app is out, and the developer deletes it then. It is a count per day, not a record per person: no cookies, no IP address is kept with
it (only the same short-lived hash of your IP address the Romulus server keeps to limit abuse, below), and nothing is
counted when your browser sends Do Not Track or Global Privacy Control. The counts are not public.

## The Romulus server

To count space and stop abuse, the Romulus server keeps, for each sync account: the encrypted lists, a hash
of your sync key's id (not the key), how much space you use and how often you write, when you last ran out of
space, a hash of each device's pass, and, if you paid, which plan, until when and the Stripe ids above. Supabase
hosts it, and handles that data, and its own logs and backups, under its own privacy policy. None of it is sold, and it
is used only to run Romulus.

**IP addresses.** To limit abuse, the server counts how often one network does certain things: making accounts, pairing
devices, uploading, downloading, sending cloud tasks, reporting replies and using the website's forms. Each count is
kept under a hash of the IP address, not the address itself. A count is no longer needed after one to three days, and
is removed the next time someone uses that same feature after that. With a reported reply, the hash stays as long as
the report.

**Notifications and WhatsApp.** The server keeps your phone's notification address until you turn notifications off,
the phone stops accepting them or you delete your account. Encrypted replies and WhatsApp messages wait there until one
of your devices takes them. Ones nobody takes are due for removal after 14 days (replies) or 3 days (WhatsApp), and go
when the next one arrives.

### Reported AI replies

When you report a reply, the server keeps that reply's text as it was written, which AI wrote it, your reason, the time
and a hash of your IP address. The developer can read these, to deal with offensive or harmful output. The report has no
account, key or task on it, but if the reply itself mentions something private, so does the report. Reports are due for
removal after 180 days, and go when the next report arrives. Because nothing links a report to your account, deleting
your account does not delete it.

With a paid plan it also keeps:

- **History**: one copy of each list per day for 30 days, so you can restore a day. The copies are as
  encrypted as the lists, so nobody but your devices can read them, and they go when the lists are deleted.
- **Family** (the family/group plan): which accounts share a plan, and when each joined. A family code is kept for at most 2 days.
- **Supporters list**: only if you type a name into the optional field when you pay, that name is shown in
  the app and at the bottom of the Romulus website while you pay. Leave it empty and you are not listed.

### Romulus cloud

If none of your computers is on to take an Agent task, your phone can offer to send it to Romulus cloud. So can
a computer with no AI connected yet. Nothing goes until you say yes, on that device ("Always", "Just this once" or
"No thanks" on the Agent tab, or "Use Romulus cloud" on Home, which means always; Settings, Agent changes it).

- **A question about your day on Home** ("what is on my agenda today") can go there too, on a phone with no AI of
  its own, when none of your computers answers it in a few seconds and you have chosen "Always". What is sent then
  is the question, your open tasks' names and dates, your calendar for the days it asks about and, when the question
  is about them, your pantry and recipes, grocery list and last orders, logged hours or group lists, with the same
  private checks. Your notes, health numbers and email are not sent there unless you chose "Everything: the quickest
  AI", and your health numbers only if you also allowed that (email is only ever read on a computer). No task is made of it and nothing of it is kept: the answer comes back in the same call, sealed to
  a key made on your phone for that one question, and the AI gets no web search for it.
- **What is sent**: that one task (its title, your notes and the conversation on it) and your "What Claude knows
  about you" notes, leaving out any line with one of your private words, a card number or an ID number. The app
  won't send your other lists, Finance, the Locked profile, photos, or a task with a private word, a card number or
  an ID number in it. These checks run in the app, before anything leaves your phone. Your account is named by a
  one-way code made from your sync key; the key itself isn't sent.
- **Who sees it**: the Romulus server passes it to Anthropic's Claude, which answers it with web search. Anthropic
  handles it under its commercial terms (API data is not used to train its models). The server keeps the task only in
  memory while it is answered; it is never saved or logged.
- **The answer** is sealed with a one-time key that only the phone that asked has, kept until that phone picks it up,
  then deleted (if it never does, at the first cloud task anyone sends after 2 days). Its links come from the web and aren't checked, and the app says so
  under the answer.
- **What is kept**: per account per month, how many cloud tasks you used and roughly what they cost, to apply your
  plan's allowance; and a hash of your IP address (see "IP addresses" above), to stop people making accounts to use
  free tasks.
- **With a browser inside the Android app** (off until you say yes to it, the first time a task needs one; Settings,
  Agent changes it). For a task that needs clicking around (a cart, a form, a booking), Romulus cloud can work a
  browser that runs inside the app on your phone. Then the AI also sees the pages that browser opens, including pages
  of sites you signed in to there, the same way it reads a web page. The browser, its sign-ins and its site data stay
  on your phone, and "Sign it out everywhere" in Settings clears them. The app, not the AI, holds the rules: it never
  types a password, PIN, card number or code, never opens your mail, calendar or files, and never presses a button
  that buys, sends, submits, books, posts, cancels or deletes until your latest reply is a yes on that site. The
  server keeps nothing of such a run: the phone sends the conversation so far with each step, and it is never saved
  or logged.
- **Repeating tasks while every device is off** (paid plans, off until you switch it on for a task: "Also run it
  when all my devices are off", under the task's Repeat). This is the one case where a copy of a task is kept on the
  Romulus server between runs, so read this before you switch it on:
  - What is kept: that task's title, your notes on it, its last few messages, and your "What Claude knows about you"
    notes, with the same things left out as above. A task with a private word, a card number or an ID number can't
    be switched on, and its copy is removed if it later gains one.
  - How it is kept: locked with a key that only the cloud Agent's program has, not the database. So the stored copy
    is not readable in the database, but it is not end-to-end encrypted the way your lists are: whoever runs the
    server and holds that key could open it. On the Romulus server that is the developer.
  - When it runs: only if none of your devices ran that round within a few minutes of its time. The answer is locked
    with a key that lives on the task inside your own encrypted list, so only your devices can read it; it waits
    until one of them opens the app (14 days at most).
  - A browser for reading pages: with no phone on to hold a browser, such a run may open web pages in a browser
    rented from a hosted browser service (Browserbase), to read ones a plain page fetch can't. That service sees the
    web addresses the run opens and anything it types into a page, such as a search; it is not sent your task, your
    notes or your account. The browser is new for every run and is signed in nowhere: it has no saved cookies or
    profile, recording and logs are switched off at the service, and it is closed when the run ends. The server, not
    the AI, holds the rules, and here there is no yes that unlocks anything: it never signs in, never types a
    password, PIN, card number or code, never opens mail, calendar or file sites or a private network address, and
    never presses a button that buys, sends, submits, books, posts, signs up, cancels or deletes. A task that needs
    a sign-in gets an answer saying so and waits for one of your devices, where the browser and its sign-ins are
    your own. The minutes that browser is open count toward your plan's allowance.
  - Switching it off, deleting the task or deleting your account removes the copy. A copy none of your devices has
    refreshed for 14 days is removed by itself, and after three unread answers it stops running until you are back.
- The code that does this is public: `supabase/functions/cloud-agent` and `renderer/js/cloud-agent.js`.

## Permissions on iPhone

- **Notifications**: reminders.
- **Health** (read only): the kinds listed under "Health" above, when you turn on Health.
- **Microphone and speech recognition**: to add a task by talking, and for "Hey Romulus" when you turn it on (only
  while Romulus is open).
- **Camera and photos**: when you add a picture to a task, and to scan the pairing code from your computer.
- **Face ID**: to unlock Finance.

## Permissions on Android

- **Microphone**: to add a task by talking, and for "Hey Romulus" when you turn it on.
- **Notifications**: reminders, and the notice that shows while "Hey Romulus" is listening.
- **Biometrics**: to unlock Finance.
- **Camera** (through Google's code scanner): to scan the pairing code from your computer.
- **Health Connect** (read only): the kinds listed under "Health" above, when you turn on Settings → Health.
- **Usage access**: for Screen time, when you turn it on. See "Screen time" above.
- **Display over other apps**: for "Hey Romulus", when you turn it on.

## Deleting your data

- **On a device**: uninstalling the app removes everything it kept there.
- **On the Romulus server**: Settings → Device sync → **Delete my account** (three clicks and a number typed in) deletes
  your lists, their history, your photos and files, your email address for links, notification addresses, repeating cloud
  tasks and account record there, and cancels a paid plan. If a plan can't be cancelled, the app tells you, and you can
  cancel it from your Stripe receipt. Turn sync off on your other devices first, or they will upload their copy again. If
  you no longer have any device with Romulus on it, nobody can read what is left there, us included, and without your key
  we can't tell which encrypted account is yours.
- **Your key, when you delete**: to find everything that is yours, the app sends your sync keys to the server over an
  encrypted connection. This is the one time they leave your devices for it. They are used for that request, not
  saved.
- **What deleting leaves behind**: your monthly count of cloud tasks and their cost, under a one-way code; the limits
  kept under a hash of your IP or email address, for a few days; replies you reported; an email address left on the
  website, which isn't tied to an account; Stripe's own payment records; and any backup Supabase holds, until it expires.
- **On your own Supabase project**: delete the project, or the rows in it.
- **At an AI service**: use that service's own settings.

## Children

Romulus is not directed at children under 13.

## Changes and contact

Changes to this policy are made in this file, and its history is public. Questions: open an issue on
[the Romulus repository](https://github.com/jamesbobdev-gif/Romulus/issues), or for anything private, use
**Report a vulnerability** on its Security tab.
