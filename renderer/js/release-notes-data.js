/* Patch notes for "What's new" (whats-new.js). Made by scripts/release-notes.js from the commits; don't edit by hand. */
window.ROMULUS_NOTES=[
 {
  "version": "1.3.162",
  "notes": [
   "Product Hunt listing and gallery images",
   "Calendar tab like Notion Calendar"
  ],
  "details": [
   "Product Hunt listing and gallery images. Demo at phone size.",
   "Calendar tab like Notion Calendar. Instant calendar answers on Home. The Calendar tab shows day, week (3 days on a phone) and month, with every connected calendar's events beside dated tasks, coloured by calendar. Drag to make an event (typed words like \"lunch tomorrow 1pm\" set the time), drag to move, pull the bottom edge to resize, click for details with a Join button, edit, delete, or make a task. Sidebar: small month and calendar switches. Keys T, D, W, M, J, K, N, Esc."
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
   "Calendar tab like Notion Calendar"
  ],
  "details": [
   "Calendar tab like Notion Calendar. Instant calendar answers on Home. The Calendar tab shows day, week (3 days on a phone) and month, with every connected calendar's events beside dated tasks, coloured by calendar. Drag to make an event (typed words like \"lunch tomorrow 1pm\" set the time), drag to move, pull the bottom edge to resize, click for details with a Join button, edit, delete, or make a task. Sidebar: small month and calendar switches. Keys T, D, W, M, J, K, N, Esc."
  ]
 },
 {
  "version": "1.3.159",
  "notes": [
   "Home: Made view removed"
  ],
  "details": [
   "Home: Made view removed. A wide window hides the Chat / Tasks switch."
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
   "Home: stop jumping to the bottom"
  ],
  "details": [
   "Home: stop jumping to the bottom. A \"still waiting on you\" message was dropped by sync as a duplicate card, added back on the next draw, and each re-add scrolled Home to the end. Sync now keeps Romulus's own messages, and a new message only scrolls down when you are already near the bottom."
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
 },
 {
  "version": "1.3.149",
  "notes": [
   "Home works like Claude Duet: one thread Romulus"
  ],
  "details": [
   "Home works like Claude Duet: one thread Romulus also starts, Approve on the card, Chat / Tasks / Made. A task waiting on your yes shows Approve / Not now on its card; orders, drafts and emails open to be read first. Chat / Tasks / Made switch at the top of Home; Made lists what the Agent finished in the last 30 days."
  ]
 },
 {
  "version": "1.3.148",
  "notes": [
   "Home: \"stop the daily internship thing\" turns off"
  ],
  "details": [
   "Home: \"stop the daily internship thing\" turns off that task's repeat, after a yes. A message that starts with stop, cancel, no more or \"I no longer want\" and names a repeating task (an Agent repeat or your own recurring to-do) asks to stop it and answers in the chat, the same as tapping the repeat chip. No task is made. Nothing matching, or two equal matches: as before."
  ]
 },
 {
  "version": "1.3.147",
  "notes": [
   "Home: \"add X to my todos for work\""
  ],
  "details": [
   "Home: \"add X to my todos for work\" files X on the Work tab. The ask's own words come off the title, and \"for work\" or \"to my work list\" puts it under work. Same in the command bar."
  ]
 },
 {
  "version": "1.3.146",
  "notes": [
   "Calendar: the month in one card"
  ],
  "details": [
   "Calendar: the month in one card, in the app's new style. The days sit inside one rounded card without boxes of their own; today has a light tint and its date in a blue circle; the weekday names and dates are plain text, not small capitals; the arrows and Today are round outlined buttons; task chips, the day list and its add button are rounder. On a phone the task bars use the theme's faint colour, so they aren't bright grey in dark mode."
  ]
 },
 {
  "version": "1.3.145",
  "notes": [
   "Hours: cards and quieter labels"
  ],
  "details": [
   "Hours: cards and quieter labels, in the app's new style. The hours not turned in, the next time sheet and each day's entries sit in cards like the rest of the app; School and Work and the amounts are plain words instead of small capitals; the week card is rounder and the boxes are pills."
  ]
 },
 {
  "version": "1.3.144",
  "notes": [
   "Notes: calmer groups in the app's new style"
  ],
  "details": [
   "Notes: calmer groups in the app's new style. Groups are plain cards with their name in title case, not tinted boxes with capitals; the notes keep their colour. With a mouse, a group's grip, colour and remove wait for the pointer. The search box is wider, New group is an outlined pill beside it, and \"Take a note\" is quiet text instead of a box."
  ]
 },
 {
  "version": "1.3.143",
  "notes": [
   "Health: three pages"
  ],
  "details": [
   "Health: three pages, each section one card, in the app's new style. Today (the numbers, goals and training), Activity (the last 7 days, workouts and trends) and Food plan, under a row of names like Finance and Kitchen; the page you were on is kept on this device. Each section is a card with its rows split by hairlines, Workouts no longer folds, and workout rows line up."
  ]
 }
];
