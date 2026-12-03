/* What the Finance tab's pages are worked out from (finance-pages.js draws them):
   - spendCategory: a charge's category (Groceries, Dining & Drinks, Bills & Utilities...) from the payee's
     name, or the one he picked for that payee (kinds['cat:'+payee]).
   - spendMonth: one month's spending by category, by payee, and its biggest purchases.
   - spendPace: this month's spending day by day, running total, against last month's.
   - spendMonths: the months there is anything to show for.
   - upcomingCharges: the monthly bills and subscriptions expected in the next days, with the usual amount.
   - recurringMonth: every monthly bill on its day this month, paid or not, for the calendar.
   - accountGroups: the accounts as Checking, Savings, Credit cards, Investments and Loans, and net cash.
   - spendBudget: the monthly budget he set (kinds['budget:month']), or null.
   What counts as spending is what the cost charts count (finance-costs.js): transfers between his accounts,
   card payments and money sent to his brokerage don't.
   One of the page scripts in renderer/js (after finance-costs.js); test/finance-spend.test.js loads it too,
   so it uses no page globals. */
'use strict';

const SPEND_FC=typeof module!=='undefined'&&module.exports?require('./finance-costs'):{costsOf:costsOf,costKey:costKey,isInvest:costIsInvest,markInvestMoves:costMarkInvestMoves};
const SPEND_DAY=86400000;
// first match wins, so the narrow ones (a pharmacy, a gas station) come before the wide ones (shopping)
const SPEND_CATS=[
  ['Groceries',/\b(grocery|grocer|supermarket|kroger|safeway|publix|aldi|trader joe|whole ?foods|wholefds|h-?e-?b|wegmans|food lion|giant|stop ?& ?shop|shoprite|meijer|sprouts|albertsons|vons|ralphs|winco|costco|sam'?s ?club|instacart|market basket|piggly|fresh market|food ?4 ?less|harris teeter|hy-?vee)\b/i],
  ['Dining & Drinks',/\b(restaurant|cafe|coffee|starbucks|dunkin|mcdonald|burger|wendy'?s|taco|chipotle|pizza|domino|papa john|subway|chick-?fil|kfc|popeyes|panera|sonic drive|arby|five guys|shake shack|panda express|grill|diner|bistro|bakery|bar ?& ?grill|pub|brewery|brewing|tavern|doordash|uber ?eats|grubhub|postmates|sushi|ramen|bbq|wingstop|dairy queen|ihop|denny|waffle house|olive garden|deli|donut|boba|tst)\b/i],
  ['Auto & Transport',/\b(shell|chevron|exxon|mobil|bp|texaco|sunoco|valero|citgo|marathon|speedway|circle k|wawa|sheetz|quiktrip|racetrac|fuel|gas station|uber|lyft|taxi|parking|parkmobile|toll|e-?zpass|transit|metro|mta|bart|amtrak|greyhound|autozone|o'?reilly|jiffy lube|car wash|tire|dmv|geico|progressive|state ?farm|allstate|auto (insurance|loan|pay)|car payment)\b/i],
  ['Health & Wellness',/\b(pharmacy|cvs|walgreens|rite aid|doctor|dental|dentist|medical|clinic|hospital|urgent care|optical|vision|therapy|labcorp|quest diag|health|planet fitness|gym|fitness|yoga|peloton)\b/i],
  ['Bills & Utilities',/\b(rent|mortgage|hoa|electric|energy|power co|water|sewer|utilit|gas co|verizon|t-?mobile|at ?& ?t|sprint|mint mobile|cricket|comcast|xfinity|spectrum|cox comm|internet|insurance|loan|navient|nelnet|mohela|sallie mae|lease|trash|waste)\b/i],
  ['Software & Tech',/\b(openai|chatgpt|anthropic|claude|github|google \*?(storage|one|cloud|workspace)|icloud|apple\.com\/bill|microsoft|adobe|dropbox|notion|supabase|cloudflare|aws|amazon web|digitalocean|namecheap|godaddy|simplefin|vpn|1password|zoom)\b/i],
  ['Entertainment & Rec.',/\b(netflix|spotify|hulu|disney|hbo|max\.com|youtube|paramount|peacock|prime video|audible|crunchyroll|patreon|twitch|steam|playstation|xbox|nintendo|cinema|theatre|theater|amc|regal|ticketmaster|stubhub|concert|bowling|golf|museum|zoo)\b/i],
  ['Travel & Vacation',/\b(airline|airlines|delta air|united air|southwest|jetblue|american air|spirit air|frontier air|hotel|marriott|hilton|hyatt|airbnb|vrbo|expedia|booking\.com|hertz|avis|enterprise rent|cruise)\b/i],
  ['Education',/\b(tuition|bursar|college|university|univ|flywire|student acc(oun)?t|textbook|chegg|coursera|udemy|bookstore|school)\b/i],
  ['Home & Garden',/\b(home depot|lowe'?s|ikea|ace hardware|menards|wayfair|bed bath|furniture|hardware|garden|nursery)\b/i],
  ['Personal Care',/\b(salon|barber|hair|nails|spa|sephora|ulta|laundry|dry clean|cleaners)\b/i],
  ['Pets',/\b(petsmart|petco|chewy|vet|veterinary|animal hospital|pet )\b/i],
  ['Fees',/\b(fee|overdraft|interest|finance charge|atm|service charge)\b/i],
  ['Charitable Donations',/\b(donation|charity|gofundme|red cross|church|tithe|unicef)\b/i],
  ['Shopping',/\b(amazon|amzn|walmart|wal-?mart|target|best ?buy|ebay|etsy|shop pay|macy|kohl|nordstrom|old navy|gap|nike|adidas|h&m|zara|uniqlo|tj ?maxx|marshalls|ross|dollar (tree|general)|five below|temu|shein|apple store|store|shop|outlet|mall)\b/i]
];
const SPEND_NAMES=SPEND_CATS.map(function(c){ return c[0]; }).concat(['Other']);
const spendText=function(t){ return [t.description,t.bank,t.memo].join(' '); };
const spendRound=function(n){ return Math.round(n*100)/100; };
const spendMonthKey=function(ms){ return (typeof monthKey==='function'?monthKey:require('./util').monthKey)(ms); };
const spendMs=function(t,now){ return t.posted?t.posted*1000:now; }; // a pending charge counts as today's

function spendCategory(t,kinds){
  const mark=(kinds||{})['cat:'+SPEND_FC.costKey(t)];
  if(mark&&SPEND_NAMES.indexOf(mark)!==-1)return mark;
  const text=spendText(t);
  for(let i=0;i<SPEND_CATS.length;i++)if(SPEND_CATS[i][1].test(text))return SPEND_CATS[i][0];
  return 'Other';
}

// every charge that counts as spending → [{t, a, ms, key, kind: 'fixed' | 'variable'}]
function spendCharges(accounts,kinds,now){
  now=now||Date.now();
  SPEND_FC.markInvestMoves(accounts);
  const txs=[].concat.apply([],(accounts||[]).map(function(a){ return a.transactions||[]; }));
  const c=SPEND_FC.costsOf(txs,kinds,now);
  const out=[];
  (accounts||[]).forEach(function(a){
    if(SPEND_FC.isInvest(a))return; // buying shares isn't spending
    (a.transactions||[]).forEach(function(t){
      if(!t||!(t.amount<0))return;
      const kind=c.kindOf(t); if(kind==='skip')return;
      out.push({t:t,a:a,ms:spendMs(t,now),key:SPEND_FC.costKey(t),kind:kind});
    });
  });
  return out;
}

/* one month ('YYYY-MM') → {month, total, fixed, variable, cats: [{name, total, pct, count, items: [{t, a}]}]
   biggest first, merchants: [{key, name, total, count}] biggest first, largest: [{t, a}] the 5 biggest} */
function spendMonth(accounts,kinds,month,now){
  now=now||Date.now(); month=month||spendMonthKey(now);
  const rows=spendCharges(accounts,kinds,now).filter(function(x){ return spendMonthKey(x.ms)===month; });
  const cats={}, merch={}; let total=0, fixed=0;
  rows.forEach(function(x){
    const amt=-x.t.amount, name=spendCategory(x.t,kinds);
    total+=amt; if(x.kind==='fixed')fixed+=amt;
    const c=cats[name]=cats[name]||{name:name,total:0,count:0,items:[]};
    c.total+=amt; c.count++; c.items.push({t:x.t,a:x.a});
    const m=merch[x.key]=merch[x.key]||{key:x.key,name:x.t.description||x.key,total:0,count:0};
    m.total+=amt; m.count++;
  });
  const bySize=function(a,b){ return b.total-a.total; };
  const list=Object.keys(cats).map(function(k){
    const c=cats[k]; c.total=spendRound(c.total); c.pct=total?c.total/total*100:0;
    c.items.sort(function(a,b){ return a.t.amount-b.t.amount; });
    return c;
  }).sort(bySize);
  return {month:month,total:spendRound(total),fixed:spendRound(fixed),variable:spendRound(total-fixed),cats:list,
    merchants:Object.keys(merch).map(function(k){ merch[k].total=spendRound(merch[k].total); return merch[k]; }).sort(bySize),
    largest:rows.slice().sort(function(a,b){ return a.t.amount-b.t.amount; }).slice(0,5).map(function(x){ return {t:x.t,a:x.a}; })};
}

/* this month's running total by day against last month's → {days: [{day, now (null after today), last (null
   past last month's end)}], total (so far), lastSoFar (last month through the same day), lastTotal, today} */
function spendPace(accounts,kinds,now){
  now=now||Date.now();
  const n=new Date(now), y=n.getFullYear(), m=n.getMonth(), today=n.getDate();
  const len=new Date(y,m+1,0).getDate(), lastLen=new Date(y,m,0).getDate();
  const thisKey=spendMonthKey(now), lastKey=spendMonthKey(new Date(y,m-1,1).getTime());
  const cur=[], last=[];
  spendCharges(accounts,kinds,now).forEach(function(x){
    const k=spendMonthKey(x.ms), day=new Date(x.ms).getDate();
    if(k===thisKey)cur[day]=(cur[day]||0)-x.t.amount;
    else if(k===lastKey)last[day]=(last[day]||0)-x.t.amount;
  });
  const days=[]; let a=0, b=0, lastSoFar=0;
  for(let day=1;day<=Math.max(len,lastLen);day++){
    if(day<=today)a+=cur[day]||0;
    if(day<=lastLen)b+=last[day]||0;
    if(day===Math.min(today,lastLen))lastSoFar=b;
    days.push({day:day,now:day<=today?spendRound(a):null,last:day<=lastLen?spendRound(b):null});
  }
  return {days:days,total:spendRound(a),lastSoFar:spendRound(lastSoFar),lastTotal:spendRound(b),today:today};
}

// the months with any transaction, oldest first, this month always there → ['2026-09', '2026-10', ...]
function spendMonths(accounts,now){
  now=now||Date.now();
  const seen={}; seen[spendMonthKey(now)]=1;
  (accounts||[]).forEach(function(a){ (a.transactions||[]).forEach(function(t){ if(t&&t.posted)seen[spendMonthKey(t.posted*1000)]=1; }); });
  return Object.keys(seen).sort();
}

// the usual day of the month from the newest few charges (the middle one)
function spendUsualDay(times){
  const d=times.slice().sort(function(a,b){ return b-a; }).slice(0,6).map(function(t){ return new Date(t).getDate(); }).sort(function(a,b){ return a-b; });
  return d[d.length>>1];
}
/* the monthly bills (finance-costs.js fixed) expected from today through `days` days on: this month's when it
   hasn't come yet (a few days late still shows, as due today), otherwise next month's →
   [{key, name, amount, at (ms, the start of that day), day}] soonest first */
function upcomingCharges(accounts,kinds,now,days){
  now=now||Date.now(); days=days||7;
  SPEND_FC.markInvestMoves(accounts);
  const txs=[].concat.apply([],(accounts||[]).map(function(a){ return a.transactions||[]; }));
  const c=SPEND_FC.costsOf(txs,kinds,now);
  const n=new Date(now), start=new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime(), thisKey=spendMonthKey(now);
  const onDay=function(y,m,day){ return new Date(y,m,Math.min(day,new Date(y,m+1,0).getDate())).getTime(); };
  const out=[];
  c.fixed.forEach(function(f){
    const times=txs.filter(function(t){ return t&&t.amount<0&&t.posted&&SPEND_FC.costKey(t)===f.key; }).map(function(t){ return t.posted*1000; });
    if(!times.length)return;
    const day=spendUsualDay(times);
    const came=times.some(function(t){ return spendMonthKey(t)===thisKey; });
    let at=onDay(n.getFullYear(),n.getMonth(),day);
    if(came||at<start-5*SPEND_DAY)at=onDay(n.getFullYear(),n.getMonth()+1,day);
    else if(at<start)at=start;
    if(at-start<=days*SPEND_DAY)out.push({key:f.key,name:f.name,amount:spendRound(f.monthly),at:at,day:day});
  });
  return out.sort(function(a,b){ return a.at-b.at||b.amount-a.amount; });
}

/* every monthly bill for this month's calendar → [{key, name, amount, day (of the month), paid (charged
   already this month)}] by day */
function recurringMonth(accounts,kinds,now){
  now=now||Date.now();
  SPEND_FC.markInvestMoves(accounts);
  const txs=[].concat.apply([],(accounts||[]).map(function(a){ return a.transactions||[]; }));
  const thisKey=spendMonthKey(now), n=new Date(now), len=new Date(n.getFullYear(),n.getMonth()+1,0).getDate();
  return SPEND_FC.costsOf(txs,kinds,now).fixed.map(function(f){
    const mine=txs.filter(function(t){ return t&&t.amount<0&&t.posted&&SPEND_FC.costKey(t)===f.key; });
    const here=mine.filter(function(t){ return spendMonthKey(t.posted*1000)===thisKey; });
    // paid: on the day it came; not yet: on its usual day
    const day=here.length?new Date(here[here.length-1].posted*1000).getDate():Math.min(len,spendUsualDay(mine.map(function(t){ return t.posted*1000; })));
    return {key:f.key,name:f.name,amount:spendRound(here.length?-here[here.length-1].amount:f.monthly),day:day,paid:here.length>0};
  }).sort(function(a,b){ return a.day-b.day||b.amount-a.amount; });
}

/* → {groups: [{id, label, total, accounts}] (only the ones he has; card and loan totals are what's owed, as
   positive numbers), netCash: checking + savings − cards} */
const SPEND_LOAN=/\b(loan|mortgage|heloc|navient|nelnet|mohela|sallie ?mae|aidvantage|student|lending|sofi|upstart|affirm)\b/i;
const SPEND_CARD=/\b(card|credit|visa|mastercard|amex|american express|discover|freedom|sapphire|quicksilver|venture|platinum|rewards)\b/i;
const SPEND_SAVINGS=/\b(saving|savings|money market|mma|cd|certificate|high yield|hysa)\b/i;
function accountGroups(accounts){
  const g={checking:[],savings:[],cards:[],invest:[],loans:[]};
  (accounts||[]).forEach(function(a){
    if(!a)return;
    const label=(a.name||'')+' '+(a.org||'');
    if(SPEND_FC.isInvest(a))g.invest.push(a);
    else if(SPEND_LOAN.test(label))g.loans.push(a);
    else if(SPEND_SAVINGS.test(label)&&!(a.balance<0))g.savings.push(a);
    else if(SPEND_CARD.test(label)&&!/\b(debit|checking)\b/i.test(label)||a.balance<0)g.cards.push(a);
    else g.checking.push(a);
  });
  const sum=function(l){ return spendRound(l.reduce(function(s,a){ return s+(Number(a.balance)||0); },0)); };
  const groups=[['checking','Checking',1],['cards','Card balance',-1],['savings','Savings',1],['invest','Investments',1],['loans','Loans',-1]]
    .filter(function(p){ return g[p[0]].length; })
    .map(function(p){ return {id:p[0],label:p[1],owed:p[2]<0,total:spendRound(sum(g[p[0]])*p[2]),accounts:g[p[0]]}; });
  return {groups:groups,netCash:spendRound(sum(g.checking)+sum(g.savings)+sum(g.cards))};
}

function spendBudget(kinds){ const n=Number((kinds||{})['budget:month']); return n>0?n:null; }

if(typeof module!=='undefined'&&module.exports){ module.exports={spendCategory:spendCategory,spendCharges:spendCharges,spendMonth:spendMonth,spendPace:spendPace,spendMonths:spendMonths,upcomingCharges:upcomingCharges,recurringMonth:recurringMonth,accountGroups:accountGroups,spendBudget:spendBudget,names:SPEND_NAMES}; }
