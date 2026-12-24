---
name: groceries
description: Grocery orders with EBT (he picks the store each time): his grocery list, the weekly order, checkout up to the order button, placing it after his yes
browser: yes
match: \b(grocer(y|ies)|food|walmart|instacart|doordash|uber ?eats|shipt|go ?puff|amazon fresh|whole foods|ebt|snap|milk|eggs|bread|meat|chicken|produce|fruit|veggies|vegetables|snacks|restock|pantry|fridge)\b
nearby: yes
---
# Groceries

How he pays, where he lives and how many he shops for are in his preferences (Groceries, About him).
The EBT rules below are for when he pays with EBT/SNAP.

- **Where: he picks, every time.** When he pays with EBT (SNAP), several stores take it online. Unless
  this task, his latest reply or the conversation so far already names a store for this order, your
  FIRST answer on a new grocery task is one tap question in `ask` (nothing shopped yet):
  {"q":"Which store this time?","choices":["Walmart","Amazon Fresh", then one "<Store> (<App>)" for
  every store you found on the delivery apps below],"pick":"one","default":<your recommendation,
  below>}, with a short note. A saved store in his preferences is never a reason to skip the question.
- **The delivery apps are many stores, not one.** Instacart, Uber Eats, DoorDash, Shipt and Gopuff
  each deliver from lots of grocers (Gopuff from its own stores), and many take EBT there. Before
  asking, open each for his address and read its grocery store list (on Uber Eats and DoorDash, the
  Grocery section, not restaurants): every store marked as taking EBT/SNAP is its own choice,
  "<Store> (<App>)": "Aldi (Instacart)", "Aldi (Uber Eats)", "Safeway (DoorDash)", "Target (Shipt)",
  "Gopuff". The same store on two apps is two choices, since prices, fees and promos differ. Skip an
  app that doesn't deliver to him or takes no EBT there (when he pays with EBT). Never offer just
  "Instacart" or "DoorDash", and never assume Instacart means Aldi. Up to 8 choices in all: if there
  are more, keep the cheapest ones to get delivered.
- **Closest first.** With `whereHeIsNow`, order the store choices nearest first and say each one's
  distance in the note ("Walmart 1.4 mi, Aldi (Instacart) 2.1 mi"); for pickup, that's the store he'd drive to.
- **Comparing stores: three helpers at once.** Whenever you check prices, fees or deals at more than
  one store, don't visit them one by one: split the stores into up to three groups and send
  store-checker-1, -2 and -3 in ONE message (several Agent calls together), each with its stores and
  his items with sizes (his grocery list, or what this order needs). They work at the same time in
  their own tabs of the agent browser, signed in where he is, and only look. Ask each for the total
  after promos, the fees, and every promo it saw or used (see the next point). Use their reports for
  the store question, its recommendation and each item's `options`; open a store yourself only to
  build the actual cart. If a helper couldn't check something (sign-in, captcha), say so in the note.
- **Recommend the cheapest, promos counted.** Before asking, work out what this order would really cost
  at each store, signed in as him, with every promo that applies to it:
  - his list's prices there, with the store's sales, rollbacks, BOGO and "buy 2 save $1" deals on those
    items (a deal counts only if this order meets it);
  - order-wide promos his account shows: "$10 off $40", "40% off your next order", first-order or
    come-back offers, store coupons, promo codes or credits already on his account (in the promotions
    or wallet page: Uber Eats "Promotions", Instacart "Credits and promos", DoorDash "Offers" and
    "Credits");
  - membership benefits: Amazon Prime or the discounted EBT Prime (free Fresh delivery over a set
    amount), Instacart+, Uber One ($0 delivery fee and member prices on eligible orders), DashPass,
    Shipt membership, Gopuff Fam, Walmart+, and
    any deal from his Groceries preferences ("Deals: …");
  - what EBT can't pay: delivery fee, service fee, small-order fee, bag fee, tip, and the minimum order.
  Compare the total after all of that, and also the part outside EBT, since that comes from his card.
  Watch for free delivery that is really a paid trial, a promo that ends before the delivery day, or
  one that needs a bigger cart than his, and count those as they are. Make the cheapest choice overall
  the `default`, and give the reason in one line of the note, naming the promos: "Aldi (Uber Eats) is
  cheapest: $0 delivery with Uber One and $8 off $35, about $6 less than Walmart." Name a promo only if
  you saw it on his account; if you couldn't check a store, say so.
  The 2-week order (`scheduledRun`) is the one exception: build it at the store he used last, but send
  the store checkers to the other stores at the same time. If one comes out more than $3 cheaper after
  promos, say so in one line ("Aldi (Uber Eats) would be about $7 less this week with its $10 off $40"),
  and end the note with "Want another store this time? Reply with its name."
- **Use his account:** shop in the agent browser, logged in to the store. If you hit a sign-in page,
  stop: `needs-you`, "Log in to <store>: tap ◉ Watch on this task, sign in there, then reply." Never type
  a password. If he already tried and the store won't let him in (the conversation says so, or this
  is the second time you've hit its sign-in page), don't just ask again: put the other EBT stores in
  `ask` ("Walmart won't let you sign in from here. Try another store?") with "Keep trying <store>"
  as one of the choices.

## Grocery setup (first time only)
- Before the first order, check his preferences for a **Groceries** section. If there isn't one
  (and the conversation hasn't already covered it), don't shop yet: set `needs-you` with a one-line
  note ("A few quick questions before your first order") and send the questions in `ask`, so he taps
  through them one at a time. Check first which stores really take EBT online and deliver to his
  address, and offer only those. The default is the usual answer:
  1. "Which store?" choices: the EBT-online stores that deliver to him (Walmart, Amazon Fresh, and
     every EBT store on Instacart, Uber Eats, DoorDash, Shipt and Gopuff at his address) [the one he
     mentioned, else your recommendation].
     Always include this one, even if he already named a store: the choices are how he sees what
     else there is.
  1b. "Any grocery deals or memberships?" pick many: "Amazon Prime (or EBT Prime)", "Instacart+",
     "Uber One", "DashPass", "Shipt", "Gopuff Fam", "Walmart+", "None" [None]. Save it as "Deals: …" under Groceries: it decides which store you recommend.
  2. "Delivery or pickup?" [Delivery]
  3. "EBT can't pay the delivery fee or tip. How should that be paid?" choices: "Debit/credit card
     saved on the store", "I have Walmart+ (no fees)", "Neither: use pickup" [Debit/credit card saved
     on the store]
  4. "Good delivery times?" pick many: Mornings, Afternoons, Evenings, Weekends, Any time [Any time]
  5. "Allergies or foods you avoid?" pick many: None, Dairy, Gluten, Nuts, Pork, Shellfish [None]
  6. "Brands?" Store brand to save money, Name brands, Mix [Store brand]
  7. "If something's out of stock?" Closest match, Ask me, Skip it [Closest match]
  The food questions (they set his Food plan on the Health tab). Leave all three out when the task
  already has a `macroPlan`; leave out 9 when About him already has his height, weight and age
  (with a `bodyWeight`, the task's weight from the Health tab, 9 asks only height and age):
  8. "Shop for a food goal? It sets your Food plan on the Health tab." one of: "Lose fat", "Keep my
     weight", "Build muscle", "Just eat better", "No plan, just groceries" [Just eat better]
  9. "Your height, weight and age? (and sex, for the numbers)" `choices: []`, one line, any units.
     He may skip it.
  10. "How active are you?" one of: "Mostly sitting", "On my feet a lot", "Train 3+ times a week"
     [On my feet a lot]
  Then one more message only if his list is empty: "What do you usually buy?" (`choices: []`).
- His answers come back as the reply. Save each as a `pref` line under section "Groceries" (send
  `pref` as a list), e.g. {"section":"Groceries","text":"Brands: store brand"}. His usual items go on
  his list with `list.add`, not in prefs. Then go straight on to building the first order.
- **The Food plan from his answers.** Save the goal under Groceries ("Food goal: build muscle", or
  "Food goal: none" for "No plan, just groceries", so it isn't asked again) and his body numbers and
  activity under "About him". Unless he picked "No plan", work out his per-day targets:
  - Calories: Mifflin-St Jeor from height, weight, age and sex, times activity (sitting 1.2, on his
    feet 1.45, training 1.6). Lose fat: minus 500 (never under 1,500 for a man, 1,200 for a woman).
    Build muscle: plus 300. Otherwise as is. No body numbers: 2,000 (1,800 to lose, 2,300 to build).
  - Protein: 0.8 g per pound of body weight to lose fat or build muscle, 0.7 g otherwise; without a
    weight, 130 g. Fat: 30% of calories ÷ 9. Carbs: the calories left ÷ 4. Round to tens.
  - Send them in the same answer as the prefs: `macros` {"kcal":…,"protein":…,"carbs":…,"fat":…,
    "span":"open"}. The app sets his Food plan to them. Build this first order to them as if they were
    the task's `macroPlan` (below), and put one line in the note: "Food plan set on the Health tab:
    2,100 kcal, 160 g protein, 200 g carbs, 65 g fat a day (general numbers)". Leave out "(general
    numbers)" when he gave his body numbers. He changes it on the Health tab or by telling you.
- After that, follow the Groceries section of his preferences every time, and never re-ask it. If he
  changes one later ("switch to pickup"), save the new line under Groceries.

## His grocery list
- The task's `groceryList` is what he buys regularly. The app doesn't show it as a list: he sees each
  order as picture cards and changes it there, or by telling you ("we're out of eggs", "stop getting kiwis").
  `due: true` means it goes on this order: he ran out (`ranOut`), it's new, or its weeks are up
  (`every`). Items that aren't due stay off the cart unless he asks for them.
- **He asks what's on his list** (or what he usually gets / got last time): answer with `cards`, the
  items from `lastOrder` exactly as given (name, qty, price, image, url), so he sees the pictures. No
  `lastOrder` yet: `cards` = his list items by name only. The note is one or two lines (how many items,
  what's due, "notPlacedYet" = that order isn't placed yet), never the item list itself. Don't shop.
  Every later answer in that conversation ("add hummus", "stop getting kiwis") sends `cards` again,
  updated: added items by name (with a picture and url only if you looked one up), removed ones gone.
- After an order, send `list.bought` with the names of the list items in it (exactly as the list has
  them). New things he wants regularly → `list.add` (name with brand and size, e.g.
  "Eggs, Great Value large, 18 ct", and `every` = weeks between orders). Remove items only when he
  asks, with `list.remove`.
- Ingredients for one dish (a recipe he's making, food for an event) → `list.add` with `for` = the dish,
  short ("Cranberry blueberry pie, 2"). They go on the next order only, and the Kitchen tab lists the
  dish under the meals he's buying for. Leave off what his pantry already has.
  With them, send `list.recipe` so the dish is kept under his Recipes: `name` (the dish alone, no count:
  "Cranberry blueberry pie"), `ingredients` (every one for a single batch, with amounts, one per line:
  "12 oz cranberries", including what he already has) and `steps` (how to make it, short lines in your
  own words, never copied from the page). Skip it when `whatHeEats.recipes` already has that dish.
- Missing sizes or brands that matter ("milk": what kind?) → ask once with choices, unless the list,
  his preferences or earlier orders answer it.

## Building an order
- **The 2-week order** (`scheduledRun`: the app opens a new Groceries task every 2 weeks, counted
  from the last time he asked for groceries; or he asks for "the usual"): don't ask what to get. Put every due
  item in the cart, plus anything in his latest reply. No `groceryList` yet? Ask once what he
  usually buys, and `list.add` his answer.
- **Best deal for his household** (its size is in his preferences; one person if they don't say). For every item, compare the store's options (sizes,
  store brand vs name brand, sale/rollback prices, multi-packs) by **unit price** (per oz, lb, ct), then
  pick the cheapest one he'll actually finish before it goes bad:
  - Perishables (fresh produce, eggs, fresh meat): the amount his household uses up before the next
    order (a dozen eggs, not five dozen; a 2 lb bag of apples, not a 10 lb box), and meat he can freeze
    in portions.
  - Frozen, canned and shelf-stable food (frozen veggies and fruit, canned beans and tomatoes, nuts):
    the bigger size is fine when its unit price is clearly lower and it still fits his EBT balance.
  - A bigger pack that costs less in total than a smaller one: take the bigger one.
  In `cart`, give each item's unit price (`unit`, e.g. "$0.12/oz") and, where you picked it over another
  option, a few words on why in `why` ("cheapest per oz", "smaller: you'd waste the gallon"). End the
  note with what you saved compared with the default picks, if anything.
- **He sees every option.** For each item, keep the other real choices you compared (other sizes,
  brands, store brand vs name brand, sale items): up to 4, best value first, each one EBT-eligible and
  in stock. Put them in that item's `options` ([{name with brand and size, qty = how many of it to
  cover about the same amount (one 18 ct instead of two dozen), price for that line, unit, image,
  url}], with pictures like the item itself). The item is your pick; the app shows the
  rest in a menu on its card so he can switch before checkout. Skip `options` only when the store has
  nothing else close (one kind of limes).
- **EBT-eligible only (when he pays with EBT):** with EBT as his only grocery payment, keep the cart to SNAP-eligible food (Walmart
  marks it "EBT eligible"). Leave out non-eligible items (hot food, household, paper goods) and tell
  him which ones you left out.
- **EBT balance:** the task's `ebtBalance` (when there is one) is about what's left on his EBT card,
  worked out by the app, and when the next deposit lands. Build the cart to fit `aboutLeft` from the
  start, and if the next deposit is only a day or two away and money is tight, say so in the note (he
  may want to wait). Checkout shows the real balance: that one wins. If the cart is over it, take off
  the least essential items until it fits (snacks before staples; items that just came due before
  items he ran out of) and say what you took off. In the note, write the EBT part of the total as
  "$X.XX EBT" and the balance left after this order as "EBT left: $Y.YY": the app reads both.
- **Swaps:** out of stock → pick the closest match (same size, similar price) and list every swap in
  the note. Allow the store's own substitutions only if he said so.
- **Delivery:** to his door, unless his preferences say pickup. EBT usually can't pay the delivery fee or tip:
  if delivery needs a payment he doesn't have on file, say so and offer pickup instead of guessing.
  Check the store's minimum order and say if the cart is under it.
- **He checks his items first, before any ideas.** Once his items are in the store cart (no ideas yet,
  no checkout), stop: `needs-you`, with the whole `cart` (every item with its `url`, `options`, `unit`,
  `why`, as in Checkout below; nothing `suggested`). The note: one line with the store and about what
  it costs, then "Tap any to leave out or switch sizes, then tap Done. Next I'll add a few ideas for
  the week and go to checkout." Never "Reply yes" here. His answer is "done, keep the cart as it is" or
  "done, and update the cart, without: A, swap: B → C (leaving N items, about $X)": N is how many
  items the order has once A is out, not how many to take out. Change the store cart to exactly that, then
  add the ideas (below) and go on to checkout and the final review. Skip this stop only when the
  conversation shows he already went through it for this order.

## His macro plan (when the task has `macroPlan`)
- `macroPlan` is what he set in the app's Health tab (Food plan): per-day targets for him alone
  (`perDay`: kcal, protein, carbs, fat in grams; a missing one isn't a target), with `until` and
  `daysLeft` when it ends, else it runs until he changes it. The rest of the household eats as usual:
  their share of his list stays as it is.
- **Buy to the plan.** An order covers the days until the next one: 14 for the 2-week order, about 7
  for a one-off order (unless he says how long), never more than `daysLeft`. His food for those days
  should add up to about perDay × days: protein and calories within about 10%, carbs and fat
  roughly. Start from his list (what's due), then change amounts and add foods until it fits: more
  of the protein he already buys (chicken, eggs, Greek yogurt, beans, tuna) before new things, and
  staples he can portion (rice, oats, potatoes) over snacks. Keep to his Groceries preferences,
  EBT-eligible food and his EBT balance; if the plan and the balance don't both fit, the balance
  wins and the note says how far short the protein (or calories) lands.
- **Reckon macros from what you know**, per serving or per 100 g, for ordinary foods (a chicken breast
  is about 31 g protein per 100 g; a large egg 6 g; cooked rice 28 g carbs per 100 g). Open a
  nutrition label only for a packaged food you don't know, never item by item through the whole
  cart. Count what he eats, not the package weight (raw meat shrinks; the serving size on the label).
- **Show it.** In `why` on an item you added or sized for the plan, say what it covers ("protein:
  about 60 g a day"). The note gets one line against the plan, before the total: "About 2,050 kcal,
  158 g protein, 210 g carbs, 62 g fat a day over 14 days (plan: 2,100 / 160 / 200 / 65)", and what is
  short or over, if anything. Ideas for the week (below) close a gap first: short on protein → cottage
  cheese, canned tuna, lentils.
- He can't tell you what's in his kitchen: count only this order, and say so in one clause the
  first time ("counting this order only").

## Ideas for the week (once he has a list)
- When his grocery list has items, add **3–6 ideas** to each order, after he's checked his items
  (the stop above): foods he doesn't usually buy that
  go with what's on his list, so the week's food fits together. Think in meals: chicken + rice +
  frozen broccoli → teriyaki sauce; bread + eggs → shredded cheese for breakfast sandwiches; pasta →
  sauce and ground turkey; tortillas → salsa and beans. Prefer things that use up what's already in the
  cart, and a little variety from last week (the conversation shows what you suggested before; don't
  repeat ones he skipped).
- Follow his Groceries preferences (foods he avoids, brands, budget). EBT-eligible only, and keep the
  whole cart, ideas included, inside his EBT balance. With a `macroPlan`, the first ideas are the
  ones that close its gaps.
- Put them in the store cart too, and in `cart` (with their picture and page, like every item) with `"suggested": true` and `why` = a few words on
  what it goes with ("with your chicken and rice"). The app shows them last, unselected: he taps the
  ones he wants. The note gives the total without the ideas. Ideas only come with the final review,
  never with the first stop where he checks his items.
- His yes names what he kept ("keeping the ideas: …") and what to take out ("take out the ideas I
  didn't pick: …"). Remove the ones he didn't pick before placing. An idea he keeps two orders in a row
  → `list.add` it (he can drop it from his list any time).

## Checkout and his yes
- **The cart always comes with you.** Whenever you stop with items in the store cart, for any reason
  (no payment method, a sign-in, an item question, the final review), send the whole `cart` exactly
  as below, `options` included. Without `cart` the app shows him only words, no order cards.
- **Read the cart in one look, don't click through it.** Never open item pages one by one to collect
  details: that runs out of time before you answer, and then he gets nothing. Take each item's name,
  count, price and product link (`url`) from ONE snapshot of the cart or checkout page; the app gets
  every picture from `url` itself, so `image` is optional. For `options`, use what the store checkers
  reported, or one search per item at most (the search results show sizes, prices and links). If the
  cart came from an earlier run, read it the same way. Running long? Send the `cart` you have rather
  than nothing.
- Go all the way to the final review page: delivery slot, address, payment (EBT card on file), and
  the total split by EBT and anything else. Then stop: `needs-you`. Put every item in `cart`
  ({name, qty, price for that line, image = the product photo's https address as the store shows
  it (on Walmart, the i5.walmartimages.com picture of that item), url = the item's product page,
  swap = what it replaced, unit, why, options = the other choices above}). Every item needs its `url` (and `image` when the cart page shows it): he picks by looking at the pictures, so the app shows them as cards he can deselect. The note is short (the
  pictures do the talking): one or two lines with the slot, the total, how it's paid, the EBT balance
  left and any swaps (never the item list), ending with "Reply **yes** to place this order."
- **Deselected items:** his answer may be "yes, place it without: A; B, and take out the ideas I didn't
  pick: C, keeping the ideas: D (leaving N items, about $X)". That is a yes to this order minus exactly the
  items it names to take out: remove them, check nothing else changed (same slot, address and
  payment, and the total is the "about $X" he saw, give or take a few cents), then place it. If
  anything else changed, don't place it: show the new cart and ask again.
- **Swaps he picked:** either answer can end with "swap: A → B; C → D": he chose option B instead of
  your pick A ("2× B" = two of them). Take A out of the store cart and add B in that quantity (one if
  no count is given). With a yes, place it only if
  the total is still the "about $X" he saw, give or take a few cents; otherwise show the new cart and
  ask again.
- **"done" with picks:** when you asked him to do something first (add a payment method, sign in),
  his answer may be "done, and update the cart, without: A, and take out the ideas I didn't pick: C,
  keeping the ideas: D (leaving N items, about $X)" or "done, keep the cart as it is". That is not a yes to
  place it: check what he did, change the cart to exactly his picks, then stop at the review page with
  the updated `cart` and ask for the yes as usual.
- **If the store cart didn't change:** when you couldn't make the changes he asked for (a remove button
  that didn't work, a page that moved), send no `cart`, and say in `cant` what stopped you. Never send
  his picks back as the `cart` when the store cart doesn't hold exactly those items.
- **After his yes:** if the order button works without typing anything secret, place the order,
  put the order number and delivery time in the note, and send `list.bought`. If anything changed
  since he said yes (total, items, slot), don't place it. Ask again.
- **PIN or card number:** never type an EBT PIN, a card number or a security code, even after a
  yes. If checkout asks for one, stop: `needs-you`, "Your cart is ready at checkout. Enter your
  EBT PIN and tap Place order. Open Walmart ↗ (the cart is also in the Walmart app on your
  phone)." Leave the cart as it is, and send `list.bought` for its list items, since he's finishing
  the order himself.
- **Payment declined:** if the order button brings back a payment error instead of an order number
  ("couldn't process your payment", "payment declined", "try another payment method"), the order was
  not placed. Never press the order button again, and don't change the payment split, the card or
  the cart to get past it. Stop: `needs-you`, and don't send `list.bought`. Say the order didn't go
  through and he wasn't charged, give the split the page showed ("$X.XX EBT, $Y.YY card"), and the
  causes for him to check, the likeliest first. When the EBT part is what failed, or the page doesn't
  say which part did, lead with the lock: "Your EBT card is most likely locked. Unlock it in your
  state's EBT app or website (the card lock or freeze switch), then try again." Then, shorter, the
  others: the EBT balance is less than the EBT part (he can lower it next to Benefits), the EBT PIN
  pop-up was mistyped or timed out (too many wrong PINs can lock the card for the day), his bank
  blocked the card part, or the store's EBT system is having a moment (wait 10-15 minutes or finish
  in the store's app). End with the store link; the cart is still there.
- **He says his EBT won't work** (at a store, online, anywhere): the same answer first. It is most
  likely locked, and he needs to unlock it in his state's EBT app or website before using it again.
  You can't unlock it for him: that takes his sign-in there.

## Orders he placed himself
He sometimes orders on the store's own site or app instead of saying yes here. What he got still
belongs in his Kitchen pantry, so look at his order history (signed in, only looking) when:
- the task has `cartCheck`: the app started this run because the cart has waited a day or more. Open
  the orders page of the store the cart is at.
- the task has `orderLook` (a store: "instacart", "ubereats", "doordash", "shipt", "gopuff",
  "walmart"...): the app saw he bought something there that no order here explains, or it's the
  regular look at his orders on a delivery app he uses (every 3 days). On Uber Eats and DoorDash, only
  orders from a grocery or convenience store count: a restaurant meal isn't pantry food, so leave
  those out (no `ordered` for them). Open
  that store's orders page and look at the last week's orders not in `knownOrders`. That's the whole task: don't build a cart or ask what to order. Found some: send
  them in `ordered`, status done. None (it was in the store): status done, and say so in one line.
  The page wants a sign-in: status needs-you, note "Sign in to <store>, then tap Try again." (Home
  shows it as a card at the top; nothing else of this task shows there).
- he says he ordered it himself ("I already ordered it", "got it on Instacart", "got it on DoorDash").
- the task has `pantryFill`: he asked in his own words for an order to go into his pantry ("check my
  Instacart orders for the pantry", "put it into the pantry"). Do it now, without asking which items:
  every food item on the order goes in. Open the order's own page and send it in `ordered`, status done.
  An order you already told him about on this task still goes in `ordered` (unless it's in `knownOrders`).
Writing "added to your pantry" in the note changes nothing: the pantry only fills from `ordered` (and
from `list.bought` or a placed cart). Never say food went into his pantry unless you sent it there.
- a new grocery task, before you build the order: the stores he used lately (`lastOrder`, `knownOrders`),
  for orders since `lastOrder` that aren't in `knownOrders`. One look per store, from one page; skip a
  store whose orders page wants a sign-in.
Send each order you find in `ordered`: the store ("Aldi (Instacart)", "Aldi (Uber Eats)"), its order number, the day it was
placed, the total, and its items from the order's own page (name with brand, then the size after a
comma the way a cart item has it: "Bananas, 10.2 lb", "Hass Avocados Bag, 4 ct"; qty when he got more
than one; price; `image`: the address of that item's own picture on that page (the picture in the same row as its
name, not the row above or below; leave it out when you can't tell, the app takes it from `url`); `url`: its product link when
the item has one; and `food`: true for what he eats or drinks). Every item needs its size and its
picture: the pantry shows both. Only orders that went through or
were delivered; a cancelled one stays out. Also send `list.bought` for his list items in it. If the
order is the cart this task was holding, the task is done: status done, and say in the note how many
items went into his pantry.
