/* Patch notes for "What's new" (whats-new.js). Made by scripts/release-notes.js from the commits; it keeps what released versions say. */
window.ROMULUS_NOTES=[
 {
  "version": "1.3.180",
  "notes": [
   "Agent: Buy and Reserve wait for your yes"
  ],
  "details": [
   "Agent: Buy and Reserve wait for your yes. So does Remove, except on a cart page, where it only takes an item out, and Apply on a checkout, payment or application page. Apply on a job posting still opens the form. It works the same on the computer, the phone and in scheduled runs."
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
 },
 {
  "version": "1.3.165",
  "notes": [
   "Health tab: ask about your health",
   "Settings: Tabs & look is one simple list"
  ],
  "details": [
   "Health tab: ask about your health, the week in words, where the numbers come from. The Today page opens on an Ask box with suggested questions; a question goes to Home's quick answer, which reads the health numbers on your own model unless you chose otherwise. Below the numbers: the last 7 days in plain sentences, and a Connected card with the health store, when it last read, and the apps behind the numbers. Home takes more health words (sleeping, working out, protein, resting). An empty Goals card no longer shows.",
   "Settings: Tabs & look is one simple list. Each tab is one row with its switch and up/down arrows, in tab-bar order, in place of the grouped switches and the separate Order row. One line says what to do. The Theme buttons use plain words, not small capitals, and \"Custom CSS (advanced)\" reads \"Make your own colors (advanced)\"."
  ]
 },
 {
  "version": "1.3.164",
  "notes": [
   "iPhone: the Agent's notifications"
  ],
  "details": [
   "IPhone: the Agent's notifications, with a reply typed in them. Straight from Apple's push service, no Firebase on iPhone. Tapping opens the task."
  ]
 },
 {
  "version": "1.3.163",
  "notes": [
   "Home: asked what you can make"
  ],
  "details": [
   "Home: asked what you can make, suggest meals from the pantry, not only saved recipes."
  ]
 },
 {
  "version": "1.3.162",
  "notes": [
   "Product Hunt listing and gallery images",
   "Lint: widgets-phone.js is a phone page script"
  ],
  "details": [
   "Product Hunt listing and gallery images. Demo at phone size.",
   "Lint: widgets-phone.js is a phone page script, like cal-phone.js."
  ]
 },
 {
  "version": "1.3.161",
  "notes": [
   "Home: answer a message now"
  ],
  "details": [
   "Home: answer a message now, give it to the Agent, or ask which. Remembers the pick. Your pick is kept per kind of message so it is not asked again. The date and time are answered with no AI."
  ]
 },
 {
  "version": "1.3.160",
  "notes": [
   "Calendar tab like Notion Calendar",
   "Security: Electron 45.6.0"
  ],
  "details": [
   "Calendar tab like Notion Calendar. Instant calendar answers on Home. The Calendar tab shows day, week (3 days on a phone) and month, with every connected calendar's events beside dated tasks, coloured by calendar. Drag to make an event (typed words like \"lunch tomorrow 1pm\" set the time), drag to move, pull the bottom edge to resize, click for details with a Join button, edit, delete, or make a task. Sidebar: small month and calendar switches. Keys T, D, W, M, J, K, N, Esc.",
   "Security: Electron 45.6.0, tar 8 for the phone build tools, fixed search_path on four helpers. Electron 45.3.4 -> 45.6.0 (Chromium security fixes in the 45 line). mobile/: tar 8.0.5 override, as the desktop already has; clears the critical and high advisories under @capacitor/cli."
  ]
 }
];
