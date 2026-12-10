/* Patch notes for "What's new" (whats-new.js). Made by scripts/release-notes.js from the commits; don't edit by hand. */
window.ROMULUS_NOTES=[
 {
  "version": "1.3.170",
  "notes": [
   "Removing a device no longer changes the sync key",
   "Pairing is a 6-digit code"
  ],
  "details": [
   "Each device now holds a pass of its own. Remove in Settings, Devices cancels that one device, and the others carry on without doing anything. A device on an older version stops syncing after the first Remove until it is updated and paired again.",
   "Add a device shows six digits. Type them on the new device, check that both screens show the same check word, then allow it on the first device."
  ]
 },
 {
  "version": "1.3.169",
  "notes": [
   "Devices: remove several at once",
   "Remove waits while the sync key changes"
  ],
  "details": [
   "Devices: several come off sync in one key change, and Remove waits while one runs. Each Remove made a new sync key of its own, and the buttons stayed live while a key change was still running. Removing a row of devices made a chain of keys that ran into each other, and the phone and the computer ended on different ones. With two or more other devices, tick the ones to take off: one button removes them all in one key change. While a key change runs, Remove and the ticks wait, and a second key change is refused."
  ]
 },
 {
  "version": "1.3.168",
  "notes": [
   "Pairing codes work again",
   "Settings: Tabs are chips you drag"
  ],
  "details": [
   "Pairing: a typed or scanned code no longer fails with \"didn't hold a sync project address\". The address check read the sync code's \"url\", but the code keeps it under \"u\", so every pairing code was refused after the server had handed it over."
  ]
 },
 {
  "version": "1.3.167",
  "notes": [
   "Dates: type a day or pick one",
   "Screen time: what you did on each device"
  ],
  "details": [
   "Dates: one popup to type or pick a day, with an end date, a time, a reminder and a repeat. The Date button on the add box, the date on a task and the open task all open it. Type fri 3pm, dec 12-15 or mon to wed, or click a day. A to-do can run over several days or between two times, and can remind you. The calendar shows a to-do that runs over several days across them, and a to-do can be dragged to another day. Start a to-do with remind me to and it gets a reminder.",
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
 },
 {
  "version": "1.3.159",
  "notes": [
   "Home: Made view removed",
   "Home: a question starting with hmm"
  ],
  "details": [
   "Home: Made view removed. A wide window hides the Chat / Tasks switch.",
   "Home: a question starting with hmm, um, ok so... is answered at once, not made a to-do."
  ]
 },
 {
  "version": "1.3.158",
  "notes": [
   "Home: quick answers remember past a task",
   "Say Romulus is not the ROMULUS malware"
  ],
  "details": [
   "Home: quick answers remember past a task. A quick answer read back only until the first message that became a task, so one task in the chat wiped everything before it. It now reads past task cards, each given as its title and what came of it; failed answers and Romulus's own messages are skipped. Tasks your own model worked stay hidden from cloud AIs.",
   "Say Romulus is not the ROMULUS malware. A malware platform also named ROMULUS was reported in October 2026."
  ]
 },
 {
  "version": "1.3.157",
  "notes": [
   "Apps: Spotify"
  ],
  "details": [
   "Apps: Spotify, through its own Web API. The Agent can play, pause, skip, queue, search and read playlists; making or adding to a playlist follows the changes switch, removing songs waits for your yes. You paste the Client ID of an app made at developer.spotify.com and signs in in the browser (PKCE, fixed loopback redirect)."
  ]
 },
 {
  "version": "1.3.156",
  "notes": [
   "Demo: food photos on the cart"
  ],
  "details": [
   "Demo: food photos on the cart, 30 fps video, the yes said on Home. The site plays the mp4. The demo says yes on Home, then the Agent tab places the order. Home: an order waiting on a yes has Place the order and See the order on its card."
  ]
 },
 {
  "version": "1.3.155",
  "notes": [
   "Updates: What's new shows the patch notes once"
  ],
  "details": [
   "Updates: What's new shows the patch notes once after an update."
  ]
 },
 {
  "version": "1.3.154",
  "notes": [
   "Home: a calendar link sent as a message"
  ],
  "details": [
   "Home: a calendar link sent as a message is added in Settings, not made a task."
  ]
 },
 {
  "version": "1.3.153",
  "notes": [
   "Home: what the Agent asks"
  ],
  "details": [
   "Home: what the Agent asks (questions, yes or no) shows at the top of Home too."
  ]
 },
 {
  "version": "1.3.152",
  "notes": [
   "Home: stop jumping to the bottom",
   "Home: brief lists one task a line"
  ],
  "details": [
   "Home: stop jumping to the bottom. A \"still waiting on you\" message was dropped by sync as a duplicate card, added back on the next draw, and each re-add scrolled Home to the end. Sync now keeps Romulus's own messages, and a new message only scrolls down when you are already near the bottom.",
   "Home: brief lists one task a line, each a link. Suggestions at the top of the chat."
  ]
 },
 {
  "version": "1.3.151",
  "notes": [
   "Tab bar: sit closer to the top"
  ],
  "details": [
   "Tab bar: sit closer to the top on a computer."
  ]
 },
 {
  "version": "1.3.150",
  "notes": [
   "Sync: one compare-and-swap loop for every side row",
   "Agent routing: fixed rules only"
  ],
  "details": [
   "Sync: one compare-and-swap loop for every side row. Each side row (notes, hours, health, kitchen, shared settings, year in review, standing permissions, update answers, devices, Agent memory, Group lists) had its own copy of download, merge, upload-or-retry.",
   "Agent routing: fixed rules only. Remove d1 and route learning. Tasks now go the same way every time: tags, money, legion, study, coach, #claude, vague school work, private words, an ongoing conversation, your rules, your default, then auto (keywords plus which side is up and how much cloud usage is left). The d1 pre-check on the mini PC and the per-type lane scores are gone, so no task waits on d1 and the Routed note says exactly why. Old :learned rows keep their routes key, unread."
  ]
 }
];
