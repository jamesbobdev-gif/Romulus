/* Patch notes for "What's new" (whats-new.js). Made by scripts/release-notes.js from the commits; it keeps what released versions say. */
window.ROMULUS_NOTES=[
 {
  "version": "1.3.186",
  "notes": [
   "A new device no longer switches your tabs off",
   "Screen helper: a yes to a click never covers a command",
   "Pairing: scanning a sync code asks first",
   "Group: Invite is safe when you're offline",
   "Screen time: Delete everything means everything",
   "Year in review: no Money card for years without data"
  ],
  "details": [
   "A new device no longer switches your tabs off. A new phone's or computer's starting tabs could count as your choice and switch off School, Calendar, Kitchen and others on your other devices. Now only tabs you switch yourself carry over.",
   "Screen helper: a yes to a click never covers a command. A yes to clicking Send no longer lets it run a command next: that gets its own question. It also says it saw your screen only when the picture was really sent.",
   "Pairing: scanning a sync code asks first. Scanning a whole sync code now shows which sync project your lists would move to and waits for your OK, as typing a pairing code already does.",
   "Group: Invite is safe when you're offline. If your group can't be checked, Invite asks you to try again. Before, it could start a new, empty group.",
   "Screen time: Delete everything means everything. The last few minutes, still waiting on the computer, are deleted too. Before, they came back.",
   "Year in review: no Money card for years without data. A year that ended before your first bank transactions no longer shows a Money or Net worth card with the dates backwards."
  ]
 },
 {
  "version": "1.3.185",
  "notes": [
   "The Agent can open your folder again",
   "Calendar: events keep their times and details",
   "Food plan: a weigh-in no longer clears it",
   "Quit and updates finish after the screen helper was open"
  ],
  "details": [
   "The Agent can open your folder again. Since 1.3.180, tasks that needed the folder you share with the Agent failed, saying the folder was gone.",
   "Calendar: events keep their times and details. Changing an event's name or place leaves its time, length and description alone. Events that run over several days show on every day, and calendar links and iCloud events are read in their own time zone. Home finds events later in a busy Google Calendar.",
   "Food plan: a weigh-in no longer clears it. A weigh-in, or your answer about AIs, on another device could clear the plan everywhere.",
   "Quit and updates finish after the screen helper was open. Once the screen helper had been opened, Quit and the restart for an update could get stuck."
  ]
 },
 {
  "version": "1.3.184",
  "notes": [
   "Email: your own model reads it first",
   "Receipts are read only by your own model",
   "A simpler first minute",
   "Screen time syncs between your devices"
  ],
  "details": [
   "Email: your own model reads it first. With a local model set up, it reads your email for dates, the morning look-ahead and email triggers. A cloud AI is asked only when it doesn't answer. \"Keep email on my own computer\" (Settings, Calendar & email) means none is ever asked.",
   "Receipts are read only by your own model. Finance no longer sends receipt emails to a cloud AI. Without a local model set up, new receipts aren't read.",
   "A simpler first minute. A new install opens on Home, ready for a message, with no welcome card. When a message needs an AI and none is connected, its card offers Romulus cloud or a free AI.",
   "Screen time syncs between your devices. The Romulus server was refusing the Screen time record, so each device kept its own. It is accepted now."
  ]
 },
 {
  "version": "1.3.183",
  "notes": [
   "Backup restore: a finished Agent task comes back with its whole conversation"
  ],
  "details": [
   "Backup restore: a finished Agent task comes back with its whole conversation. A task that was missing on this device used to come back without its older messages."
  ]
 },
 {
  "version": "1.3.182",
  "notes": [
   "Health: asks before a cloud AI gets your health data",
   "Easy Apply also waits when a button carries it as a second name"
  ],
  "details": [
   "Health: asks before a cloud AI gets your health data. Your weight, Food plan and daily numbers go only if you allow it. Until then, groceries and meal ideas are not sized to your Food plan. Change your answer any time on the Health tab, under Food plan. Update your other devices too: older versions do not check your answer.",
   "Easy Apply also waits when a button carries it as a second name. The computer now picks a button's name from everything the page's outline says about it. That choice knows the one-tap applies too, so an icon, another label or a box around the button does not hide them."
  ]
 },
 {
  "version": "1.3.181",
  "notes": [
   "Privacy policy: matches what the app and server do today",
   "Agent browser: the yes checks go by the page's own snapshot"
  ],
  "details": [
   "Privacy policy: matches what the app and server do today. Health, screen time, reported replies, notifications, chat apps, IP hashes, file encryption and what deleting an account removes.",
   ""
  ]
 },
 {
  "version": "1.3.180",
  "notes": [
   "Agent: Buy and Reserve wait for your yes"
  ],
  "details": [
   "Agent: Buy and Reserve wait for your yes. So does Remove, except on a cart page, where it only takes an item out, and Apply on a checkout, payment or application page. Apply on a job posting still opens the form. It works the same on the computer and the phone."
  ]
 },
 {
  "version": "1.3.179",
  "notes": [
   "Devices: a warning when one stops syncing",
   "Phone browser: asks before Subscribe or bids"
  ],
  "details": [
   "Devices: a warning when one stops syncing. A bar at the top, and a line under Devices in Settings, shows when a device has not synced for 4 days while another has, or when this device seems to be syncing alone. A device that was just switched off can show up too: \"It's fine\" puts the warning away.",
   "Phone browser: asks before Subscribe or bids. It now waits for your yes on buttons such as Subscribe, Start free trial and Place bid, and on ones that only say Confirm, Accept or Join, as the computer already did."
  ]
 },
 {
  "version": "1.3.178",
  "notes": [
   "Agent: a repeating task ticked off says"
  ],
  "details": [
   "Agent: a repeating task ticked off says when it comes back, with Stop repeating. Ticking off a repeating Agent task only closes that round; its next scheduled run opens it again, which read as a task that would not go away. The app now says when it comes back and offers the one tap that ends the repeat."
  ]
 },
 {
  "version": "1.3.177",
  "notes": [
   "Agent: no runs on garbled files",
   "util.js: its CRLF line endings back"
  ],
  "details": [
   "Agent: no runs on garbled files. Restart when app.asar is swapped while running. A fix copied into the installed app.asar while Romulus ran left the app reading its packed files through the old file table: right lengths, wrong offsets. Once it has changed, Agent runs wait and the app restarts as soon as no agent work runs and the computer has sat idle a minute (a service copy only quits).",
   "Util.js: its CRLF line endings back."
  ]
 },
 {
  "version": "1.3.176",
  "notes": [
   "Mini PC: the lab scripts are executable"
  ]
 },
 {
  "version": "1.3.175",
  "notes": [
   "Tabs down the side on a wide window"
  ],
  "details": [
   "Tabs down the side on a wide window, More on a narrow one. First-run lines on To do. The welcome card, the sync line and the examples line show on To do only, one line at a time; the sync line closes with an x. Finance opens on a short intro with the ways to start, not a form. Readability: white text sits on a darker accent in the dark theme, tag chips are readable there, and a phone shows a row's buttons only on the open task."
  ]
 },
 {
  "version": "1.3.174",
  "notes": [
   "Connector: a list that started encrypted is found",
   "Devices: removing a device takes typing REMOVE"
  ],
  "details": [
   "Connector: a list that started encrypted is found, not read as empty. A sync key made after the move to encrypted lists has no plain row and no moved marker, so the functions read it as an empty list and would have written their first change in the clear. A sealed row under the list's lookup id now counts as moved too.",
   "Devices: removing a device takes typing REMOVE. Remove used to be one click and an OK on a pop-up. It now opens a box under the list that says what will happen, and its Remove button stays off until the word is typed. The same goes for removing several ticked devices at once."
  ]
 },
 {
  "version": "1.3.173",
  "notes": [
   "Sync: a dropped connection is tried again"
  ],
  "details": [
   "Sync: a dropped connection is tried again in seconds, and a hung request is given up. After a miss the next try waited up to 15 minutes, the same as for a server that refuses, and a request with no answer held every later sync. A dropped connection is now retried in 15 seconds (2 minutes at most), a request is given up after a minute, and sync runs when the connection comes back."
  ]
 },
 {
  "version": "1.3.172",
  "notes": [
   "Groceries: an order saved without pictures gets them"
  ],
  "details": [
   "Groceries: an order saved without pictures gets them when it is shown. A cart is given its pictures once, when the Agent answers. If the store turned the app away that minute, the cards stayed letters for good. Now a grocery cart on screen looks up each card still without a picture by name and keeps it."
  ]
 },
 {
  "version": "1.3.171",
  "notes": [
   "Pairing: a new device gets the right key",
   "Screen time: 0 A.D. counts as a game"
  ],
  "details": [
   "Pairing: a new device gets the right key. The code carried whatever was typed in the Settings boxes, not the settings this device syncs with. A key left there unsaved paired the new device onto a key no other device was on, so it said paired and never synced.",
   "Screen time: 0 A.D. counts as a game. Its program is pyrogenesis.exe, which no rule knew, so it was filed under Other."
  ]
 },
 {
  "version": "1.3.170",
  "notes": [
   "Devices: Remove cancels one device's pass"
  ],
  "details": [
   "Devices: Remove cancels one device's pass and the sync key stays. Pairing is a 6-digit code. Each device now holds a pass of its own and sends it with every request. Remove tells the server to cancel that device's pass, so no other device has to move to a new key. Add a device shows six digits: the new device leaves a public key, this one asks before handing over, and the settings go sealed to that key with a pass."
  ]
 },
 {
  "version": "1.3.169",
  "notes": [
   "Devices: several come off sync in one key"
  ],
  "details": [
   "Devices: several come off sync in one key change, and Remove waits while one runs. Each Remove made a new sync key of its own, and the buttons stayed live while a key change was still running. Removing a row of devices made a chain of keys that ran into each other, and the phone and the computer ended on different ones. With two or more other devices, tick the ones to take off: one button removes them all in one key change. While a key change runs, Remove and the ticks wait, and a second key change is refused."
  ]
 },
 {
  "version": "1.3.168",
  "notes": [
   "Pairing: a typed or scanned code no longer"
  ],
  "details": [
   "Pairing: a typed or scanned code no longer fails with \"didn't hold a sync project address\". The address check read the sync code's \"url\", but the code keeps it under \"u\", so every pairing code was refused after the server had handed it over."
  ]
 },
 {
  "version": "1.3.167",
  "notes": [
   "Screen time: a tab for what you were"
  ],
  "details": [
   "Screen time: a tab for what you were doing on each device, and the year review ends with it. A computer notes the program and window in front and files it under a kind and a short name; the window's title is never kept. A window with no rule is asked of your own model only, with a screenshot only if you switch that on. Password managers, banks, sign-in pages and private windows count as \"Private\" and nothing else. An Android phone reads its own app-usage list. With several devices on, each quarter hour counts once."
  ]
 }
];
