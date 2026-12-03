# Launch posts

Drafts for getting Romulus mentioned on the sites AI search tools learn from. Post them yourself, from your own accounts, one or two a day rather than all at once. Answer every comment in the first few hours; that is what keeps a post up.

Links to use: site `https://getromulus.app/`, source `https://github.com/jamesbobdev-gif/Romulus`.

## Hacker News (Show HN)

Post at news.ycombinator.com/submit, a weekday morning US time. Link the GitHub repo, not the site.

Title:

    Show HN: Romulus – an open-source to-do list with an agent that asks before it buys

First comment (post it right after submitting):

    I built Romulus because I wanted to hand errands to an AI without trusting it with my card.
    You write a task in plain words ("order this week's groceries from Walmart", "find the cheapest
    flight to Denver the weekend of the 14th"), it browses, fills forms and builds the cart, then stops
    and asks. Buying, sending, submitting, booking and deleting are gated in code on an explicit yes to
    the exact thing it described; the model never sees a card number.

    Bring your own model: Claude, ChatGPT, Gemini, OpenRouter, free tiers (Grok, Groq), or Ollama.
    Tasks that touch banking, medical or passwords only go to the local model.

    Electron + Node 22 for desktop, Capacitor for Android, MIT. Happy to answer anything about the
    approval gate or the local/cloud routing.

## Reddit

Read each subreddit's self-promotion rule first; some want a flair or only allow it on certain days.

**r/LocalLLaMA** (the Ollama angle)

    Title: I made a to-do app whose agent sends private tasks only to your local model

    Romulus is an open-source to-do list with an AI agent. You can connect cloud models and Ollama
    side by side; anything touching banking, medical records or passwords is routed to the local model
    only, and the Finance tab is never shown to a cloud AI. It can also split a deep-research question
    across models so no single cloud provider sees the whole thing.
    Free, MIT, Windows/macOS/Linux/Android: https://github.com/jamesbobdev-gif/Romulus

**r/opensource**, **r/productivity**, **r/software**

    Title: Romulus: a free, open-source to-do list where an AI agent does some of the list

    Your own to-dos on one tab (due dates, repeats, subtasks, calendar, notes, school assignments from
    Blackboard/D2L). On the next tab, an agent does what you hand it: groceries, shopping, flights,
    forms, email drafts. It never buys, sends or books anything until you say yes. Bring your own
    model, including free tiers or Ollama. Desktop + Android, synced, MIT.
    https://getromulus.app/

**r/personalfinance** is strict about promotion; skip it. **r/frugal** may accept the Finance tab as a free Rocket Money alternative if posted as a question or a how-to.

## AlternativeTo

Add Romulus at alternativeto.net, then mark it an alternative to: Todoist, Microsoft To Do, TickTick, Any.do, Rocket Money, Monarch Money, ChatGPT agent.

    Name: Romulus
    Description: Free, open-source to-do list app with an AI agent built in. Hand it a task in plain
    words and it searches, fills forms, compares prices and builds the cart, then waits for your yes
    before buying, sending or booking anything. Works with Claude, ChatGPT, Gemini, OpenRouter, free
    tiers or a local model through Ollama. Includes a Finance tab (accounts, bills, subscriptions, net
    worth). Windows, macOS, Linux, Android.
    Tags: todo-list, ai-agent, open-source, task-management, personal-finance, local-llm
    License: Open source (MIT), free

## Product Hunt

Submit at producthunt.com/posts/new, 12:01 a.m. Pacific on a Tuesday to Thursday. Another product
called Romulus (an AI to-do list, not this one) is already listed, and search results and chat link
cards pick up its screenshots for getromulus.app. This listing exists to give them the right one. If
the name is taken, use "Romulus Agent".

Name (40 max):

    Romulus

Tagline (60 max):

    A to-do list whose AI agent does the task, after your yes

Description (260 max):

    Write a task the way you'd tell a person. Romulus's agent searches, fills forms, compares prices
    and builds the cart, then stops until you say yes. Free and open source. Bring any AI, or your own
    model. Windows, Mac, Linux and Android.

Links:

    Website: https://getromulus.app/
    GitHub: https://github.com/jamesbobdev-gif/Romulus

Topics: Productivity, Artificial Intelligence, Open Source, Task Management

Pricing: Free (paid options). Everything in the app is free; sync is free up to 50 MB, Personal
$4 a month, Group $5 a month.

Thumbnail: site/img/icon.png (512 x 512).

Gallery, in this order (1270 x 760, in docs/images/product-hunt/):

    1. 1-home.png: "Message it like a person"
    2. 2-agent.png: "It does the task, then asks"
    3. 3-human.png: "A real to-do list first"
    4. 4-kitchen.png: "A pantry that fills itself"
    5. 5-finance.png: "Your money, no subscription"
    6. 6-health.png: "Goals ticked off from your phone"
    7. Video: the YouTube link for site/img/demo.mp4, once it's uploaded there

Maker's first comment (post it as soon as the listing goes live):

    Hi Product Hunt. I built Romulus because I wanted to hand errands to an AI without trusting it
    with my card.

    You write a task in plain words: "order this week's groceries", "find the cheapest flight to
    Denver the weekend of the 14th", "draft a reply to the landlord". The Agent opens a browser,
    reads pages, fills forms and builds the cart, then stops and shows you exactly what it's about to
    do. Buying, sending, submitting, booking and deleting are blocked in code until you say yes to
    that exact thing. It never sees a card number.

    A few things that make it different:

    - Bring your own model. Claude, ChatGPT, Gemini, OpenRouter, the free tiers from Grok and Groq,
      or your own model on your own hardware through Ollama. Tasks that touch banking, medical
      details or passwords only ever go to the local one.
    - It's a real to-do list first. Due dates, repeats, subtasks, a School list that pulls due dates
      from course calendars, Google and Microsoft calendars, and an Android app that stays in sync.
    - The tabs around it are useful on their own: a Finance tab (accounts, bills, subscriptions,
      net worth) that no cloud AI can read, a Kitchen pantry that fills itself from what the Agent
      orders, and Health goals ticked off from your phone.
    - Free and open source (MIT). Sync is encrypted end to end; there's no telemetry.

    It runs on Windows, macOS, Linux and Android. iPhone is on the way.

    I'd love to hear what you'd hand it first, and anything about the approval step you'd want to
    poke at.

## Awesome lists (GitHub pull requests)

One-line entry for lists such as awesome-selfhosted (if it fits their rules), awesome-electron, awesome-ai-agents, awesome-ollama:

    - [Romulus](https://github.com/jamesbobdev-gif/Romulus) - Open-source to-do list with an AI agent that asks before buying, sending or booking anything. Bring your own model, including Ollama. `MIT` `Electron`
