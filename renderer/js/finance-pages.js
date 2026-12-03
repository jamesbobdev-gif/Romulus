/* The Finance tab once it's unlocked: a row of pages, each its own screen (finance.js drawFinMain calls
   finPages after the top bar).
   - Overview: what he has spent this month against last month day by day, the accounts in groups, the
     bills coming in the next 7 days, the newest transactions, and this month's top categories.
   - Spending: one month at a time, by category on a ring, with income, the budget, top payees and the
     biggest purchases.
   - Bills: the month's bills on a calendar, subscriptions (with cancel), and the monthly bills by size.
   - Transactions: every one, searched and filtered, each with its category (a tap changes it for the payee).
   - More: net worth (assets and debts over time, each account, the debts and the stocks), money in and out
     by month, the statements, EBT, and the connection settings.
   The numbers come from finance-spend.js, finance-costs.js, finance-insights.js and finance-statements.js;
   the cards from finance.js. Bank text is shown with textContent only.
   One of the page scripts in renderer/js (before finance.js, which calls it only when it draws). */
'use strict';

// five pages; the keys stay as they were saved before (a saved 'worth', the old Net worth page, opens More)
const FP_PAGES=[['dashboard','Overview'],['spending','Spending'],['recurring','Bills'],['transactions','Transactions'],['more','More']];
// one color per category, in finance-spend.js's order; the last is Other
const FP_COLORS=['#2E7D4F','#C4651A','#2742C8','#C0392B','#6B7A8F','#1F9AA8','#8E44AD','#3F8ACF','#D4A017','#A0522D','#B8860B','#5E9E3A','#4A4A52','#7F6FD0','#D6408F','#9A9A94'];
function fpColor(name){ const i=SPEND_NAMES.indexOf(name); return FP_COLORS[i<0?FP_COLORS.length-1:i%FP_COLORS.length]; }
function fpPage(){ try{ let p=localStorage.getItem('finPage'); if(p==='worth')p='more'; return FP_PAGES.some(function(x){ return x[0]===p; })?p:'dashboard'; }catch(e){ return 'dashboard'; } }
function fpSetPage(p){ try{ localStorage.setItem('finPage',p); }catch(e){} }
function fpMonthLabel(key){ const p=key.split('-'); return new Date(Number(p[0]),Number(p[1])-1,1).toLocaleDateString(undefined,{month:'long',year:'numeric'}); }
function fpCard(title,more,go){
  const c=el('div','fin-card fp-card'), h=el('div','fp-card-head');
  h.appendChild(el('h3',null,title));
  if(more){ const b=el('button','fp-link',more); b.addEventListener('click',go); h.appendChild(b); }
  c.appendChild(h);
  return c;
}
function fpSwatch(color){ const s=el('span','fin-swatch'); s.style.background=color; return s; }
// a mark saved for a payee (a category, the budget): the pages draw again with it
async function fpMark(key,value,cx){
  const r=await finApi.financeSetKind(key,value).catch(function(err){ return {ok:false,error:err.message}; });
  if(!r.ok){ if(r.error==='locked'){ fin.data=null; renderFinance(); } return false; }
  fin.data.kinds=r.kinds; cx.redraw(); finSyncSoon();
  return true;
}

function finPages(v,d,cur,folds){
  const txs=[], all=[];
  costMarkInvestMoves(d.accounts); // money sent to his brokerage isn't spending
  d.accounts.forEach(function(a){ a.transactions.forEach(function(t){ txs.push(t); all.push({t:t,a:a}); }); });
  all.sort(function(x,y){ return (y.t.posted||Infinity)-(x.t.posted||Infinity); });
  // what the Agent bought with it (order-match.js), and the purchases read from email
  const agentBought=agentOrders(state.tasks);
  const bought=matchOrders(txs,agentBought.concat(emailOrders(d.receipts,agentBought)));
  // a food store's charge nothing explains: he ordered in the store's own app, so the Agent looks (grocery-list.js)
  if(typeof lookForOwnOrders==='function')lookForOwnOrders(storesToCheck(txs,bought,state.tasks));
  const cx={d:d,cur:cur,txs:txs,all:all,bought:bought,costs:costsOf(txs,d.kinds),folds:folds};
  const nav=el('div','fp-nav'); nav.setAttribute('role','tablist');
  const host=el('div','fp-page');
  const draw=function(){
    const page=fpPage();
    nav.querySelectorAll('button').forEach(function(b){ const on=b.dataset.page===page; b.classList.toggle('on',on); b.setAttribute('aria-selected',String(on)); });
    if(page!=='more')finStopStocks();
    host.textContent=''; host.className='fp-page fp-'+page;
    FP_DRAW[page](host,cx);
  };
  cx.redraw=function(){ cx.costs=costsOf(txs,fin.data.kinds); draw(); };
  cx.go=function(p){ fpSetPage(p); draw(); const on=nav.querySelector('.on'); if(on&&on.scrollIntoView)on.scrollIntoView({block:'nearest',inline:'center'}); };
  FP_PAGES.forEach(function(p){
    const b=el('button','fp-tab',p[1]); b.dataset.page=p[0]; b.setAttribute('role','tab');
    b.addEventListener('click',function(){ cx.go(p[0]); });
    nav.appendChild(b);
  });
  v.appendChild(nav); v.appendChild(host);
  draw();
  finTellDeals(discountCheck(txs,finWho(txs)),cur);
}

/* ── Overview ── */
function fpDashboard(host,cx){
  const grid=el('div','fp-grid'), main=el('div','fp-col'), side=el('div','fp-col');
  main.appendChild(fpPaceCard(cx));
  main.appendChild(fpUpcomingCard(cx,7,true));
  main.appendChild(fpRecentCard(cx));
  side.appendChild(fpAccountsCard(cx));
  side.appendChild(fpTopCatsCard(cx));
  grid.appendChild(main); grid.appendChild(side); host.appendChild(grid);
}
// this month so far against last month, a running total by day
function fpPaceCard(cx){
  const p=spendPace(cx.d.accounts,cx.d.kinds), cur=cx.cur;
  const c=el('div','fin-card fp-card fp-hero');
  c.appendChild(el('div','mono fin-label','Current spend this month'));
  c.appendChild(el('div','fp-big',finMoney(p.total,cur)));
  if(p.lastTotal>0){
    const diff=p.total-p.lastSoFar;
    c.appendChild(el('span','fp-pill '+(diff>0.005?'bad':'good'),Math.abs(diff)<0.005?'The same as last month at this point'
      :finMoney(Math.abs(diff),cur)+(diff>0?' more than':' less than')+' last month at this point'));
  }
  const line=el('div','fin-line fp-pace'); c.appendChild(line);
  const tip=el('div','fin-tip'); tip.hidden=true; line.appendChild(tip);
  const draw=function(){ const w=line.clientWidth; if(w>0)fpPaceLine(line,tip,p,w,cur); };
  line._draw=draw; setTimeout(draw,0);
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(draw).observe(line);
  const legend=el('div','fin-legend');
  [['This month','fp-key-now'],['Last month','fp-key-last']].forEach(function(k){
    const s=el('span','fin-key'); s.appendChild(el('span','fp-key '+k[1])); s.appendChild(el('span',null,k[0])); legend.appendChild(s);
  });
  c.appendChild(legend);
  return c;
}
function fpPaceLine(host,tip,p,width,cur){
  const NS='http://www.w3.org/2000/svg', H=180, T=10, B=22, n=p.days.length;
  const old=host.querySelector('svg'); if(old)old.remove();
  const svg=document.createElementNS(NS,'svg'); svg.setAttribute('width',width); svg.setAttribute('height',H); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Spending this month so far, day by day, against last month');
  const mk=function(tag,attrs){ const e=document.createElementNS(NS,tag); Object.keys(attrs).forEach(function(k){ e.setAttribute(k,attrs[k]); }); svg.appendChild(e); return e; };
  const top=Math.max(p.total,p.lastTotal,1);
  const x=function(day){ return 2+(width-4)*(day-1)/(n-1); }, y=function(v){ return T+(H-T-B)*(1-v/top); };
  const path=function(key){ return p.days.filter(function(d){ return d[key]!=null; }).map(function(d,i){ return (i?'L':'M')+x(d.day).toFixed(1)+' '+y(d[key]).toFixed(1); }).join(' '); };
  mk('line',{x1:0,x2:width,y1:y(0),y2:y(0),class:'fin-grid'});
  mk('path',{d:path('last'),class:'fp-line-last',fill:'none'});
  const nowPath=path('now');
  mk('path',{d:nowPath+' L'+x(p.today).toFixed(1)+' '+y(0)+' L'+x(1).toFixed(1)+' '+y(0)+' Z',class:'fp-area'});
  mk('path',{d:nowPath,class:'fp-line-now',fill:'none'});
  mk('circle',{cx:x(p.today),cy:y(p.total),r:4,class:'fp-dot-now fin-dot'});
  const month=new Date().toLocaleDateString(undefined,{month:'short'});
  [1,8,15,22,n].forEach(function(day,k){ mk('text',{x:x(day),y:H-6,'text-anchor':k===0?'start':k===4?'end':'middle',class:'fin-axis'}).textContent=month+' '+day; });
  const cross=mk('line',{y1:T,y2:y(0),class:'fin-cross'}); cross.style.display='none';
  svg.addEventListener('mousemove',function(e){
    const r=svg.getBoundingClientRect(), day=Math.max(1,Math.min(n,Math.round((e.clientX-r.left-2)/(width-4)*(n-1))+1)), d=p.days[day-1];
    cross.setAttribute('x1',x(day)); cross.setAttribute('x2',x(day)); cross.style.display='';
    tip.textContent=''; tip.appendChild(el('b',null,'Day '+day));
    if(d.now!=null)tip.appendChild(el('span',null,'This month '+finMoney(d.now,cur)));
    if(d.last!=null)tip.appendChild(el('span',null,'Last month '+finMoney(d.last,cur)));
    tip.hidden=false; tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,x(day)-tip.offsetWidth/2))+'px';
  });
  svg.addEventListener('mouseleave',function(){ tip.hidden=true; cross.style.display='none'; });
  host.insertBefore(svg,tip);
}
// Checking, Card balance, Net cash, Savings, Investments, Loans: each opens to its accounts
function fpAccountsCard(cx){
  const g=accountGroups(cx.d.accounts), cur=cx.cur;
  const c=fpCard('Accounts','Net worth',function(){ cx.go('more'); });
  const netRow=function(){
    const r=el('div','fp-group fp-net'); r.title='Checking and savings, minus what you owe on cards';
    r.appendChild(el('span','fp-group-name','Net cash')); r.appendChild(el('span','fin-amt'+(g.netCash<0?' neg':''),finMoney(g.netCash,cur)));
    return r;
  };
  const hasCash=g.groups.some(function(x){ return x.id==='checking'||x.id==='cards'||x.id==='savings'; });
  let netDone=!hasCash;
  g.groups.forEach(function(grp){
    if(!netDone&&grp.id!=='checking'&&grp.id!=='cards'){ c.appendChild(netRow()); netDone=true; }
    const det=el('details','fp-group-fold'), sum=el('summary','fp-group');
    sum.appendChild(el('span','fp-group-name',grp.label));
    sum.appendChild(el('span','fin-amt',finMoney(grp.total,cur)));
    det.appendChild(sum);
    grp.accounts.forEach(function(a){
      const r=el('div','fin-acct');
      const who=el('span','fin-desc'); who.appendChild(el('span',null,a.name)); if(a.org)who.appendChild(el('span','fin-sub',a.org));
      r.appendChild(who);
      const amt=el('span','fin-amt'+(a.balance<0&&!grp.owed?' neg':''),finMoney(grp.owed?-a.balance:a.balance,a.currency));
      if(a.available!=null&&a.available!==a.balance)amt.title='available: '+finMoney(a.available,a.currency);
      r.appendChild(amt); det.appendChild(r);
    });
    c.appendChild(det);
  });
  if(!netDone)c.appendChild(netRow());
  return c;
}
function fpDayWord(at){
  const n=new Date(), start=new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime(), days=Math.round((at-start)/86400000);
  return days<=0?'today':days===1?'tomorrow':'in '+days+' days';
}
function fpUpcomingCard(cx,days,link){
  const up=upcomingCharges(cx.d.accounts,cx.d.kinds,Date.now(),days), cur=cx.cur;
  const c=fpCard('Coming up',link?'All bills':null,function(){ cx.go('recurring'); });
  const total=up.reduce(function(s,u){ return s+u.amount; },0);
  c.appendChild(el('p','fin-note',up.length?up.length+(up.length===1?' charge':' charges')+' in the next '+days+' days, about '+finMoney(total,cur)+'.'
    :'Nothing expected in the next '+days+' days.'));
  up.forEach(function(u){
    const r=el('div','fp-up'), when=new Date(u.at);
    const box=el('span','fp-date'); box.appendChild(el('span','mono',when.toLocaleDateString(undefined,{month:'short'}))); box.appendChild(el('b',null,String(when.getDate())));
    r.appendChild(box);
    const who=el('span','fin-desc'); who.appendChild(el('span',null,u.name)); who.appendChild(el('span','fin-sub',fpDayWord(u.at)));
    r.appendChild(who);
    r.appendChild(el('span','fin-amt',finMoney(u.amount,cur)));
    c.appendChild(r);
  });
  return c;
}
function fpRecentCard(cx){
  const c=fpCard('Recent transactions','See all',function(){ cx.go('transactions'); });
  const list=el('div','fin-txs');
  cx.all.slice(0,6).forEach(function(x){ list.appendChild(fpTxRow(x,cx,true)); });
  if(!cx.all.length)list.appendChild(el('p','fin-note','No transactions yet.'));
  c.appendChild(list);
  return c;
}
// spent against the budget, when he set one
function fpBudgetBar(m,budget,cur,thisMonth){
  const box=el('div','fp-budget'), left=budget-m.total;
  box.appendChild(el('div','fp-big fp-mid'+(left<0?' over':''),finMoney(Math.abs(left),cur)+(left<0?' over':' left')));
  const track=el('div','fp-track'), fill=el('div','fp-fill'+(left<0?' over':'')); fill.style.width=Math.min(100,m.total/budget*100)+'%'; track.appendChild(fill); box.appendChild(track);
  const n=new Date(), daysLeft=new Date(n.getFullYear(),n.getMonth()+1,0).getDate()-n.getDate();
  box.appendChild(el('p','fin-note',finMoney(m.total,cur)+' of '+finMoney(budget,cur)+' spent'+(thisMonth?' · '+daysLeft+(daysLeft===1?' day':' days')+' left in the month':'')+'.'));
  return box;
}
function fpTopCatsCard(cx){
  const m=spendMonth(cx.d.accounts,cx.d.kinds), cur=cx.cur, budget=spendBudget(cx.d.kinds);
  const c=fpCard('Spending this month','See all',function(){ fin.spendMonth=null; cx.go('spending'); });
  if(budget)c.appendChild(fpBudgetBar(m,budget,cur,true));
  if(!m.cats.length)c.appendChild(el('p','fin-note','Nothing spent yet this month.'));
  const top=m.cats.length?m.cats[0].total:1;
  m.cats.slice(0,5).forEach(function(k){
    const r=el('div','fin-hbar fp-cat-bar'); r.title=k.name+': '+finMoney(k.total,cur)+' in '+k.count+(k.count===1?' charge':' charges');
    r.appendChild(el('span','fin-hbar-name',k.name));
    const track=el('span','fin-hbar-track'), b=el('span','fin-hbar-fill'); b.style.width=Math.max(2,k.total/top*100)+'%'; b.style.background=fpColor(k.name); track.appendChild(b); r.appendChild(track);
    r.appendChild(el('span','fin-amt',finMoney(k.total,cur)));
    c.appendChild(r);
  });
  return c;
}

/* ── a transaction row. brief: the name, its category and the amount; otherwise also the bank's own text,
   the fixed / variable tag, the category to change, and what was bought ── */
function fpCatSelect(t,cat,cx){
  const s=el('select','fp-cat'); s.setAttribute('aria-label','Category');
  SPEND_NAMES.forEach(function(n){ const o=el('option',null,n); o.value=n; s.appendChild(o); });
  s.value=cat; s.title='Category. Changing it changes every charge from “'+costKey(t)+'”.';
  s.addEventListener('click',function(e){ e.stopPropagation(); });
  s.addEventListener('change',function(){ fpMark('cat:'+costKey(t),s.value,cx); });
  return s;
}
function fpTxRow(x,cx,brief){
  const t=x.t, kind=t.amount<0?cx.costs.kindOf(t):null, spent=kind&&kind!=='skip', cat=spent?spendCategory(t,cx.d.kinds):null;
  const r=el('div','fin-tx fp-tx'+(t.pending?' pending':''));
  const dot=el('span','fp-dot'); dot.style.background=cat?fpColor(cat):t.amount>0?'#2E7D4F':'var(--hairline)'; r.appendChild(dot);
  r.appendChild(el('span','mono fin-date',finDate(t.posted)));
  const what=el('span','fin-desc'); what.appendChild(el('span',null,t.description||'(no description)'));
  if(brief){
    what.appendChild(el('span','fin-sub',(cat||(t.amount>0?(stmtIncomeKind(t,x.a,cx.d.kinds)==='income'?'Money in':'Moved between accounts'):'Not spending'))+(t.pending?' · pending':'')));
  }else{
    const raw=[t.bank,t.memo].filter(Boolean).join(' · ');
    if(raw)what.appendChild(el('span','mono fin-bank',raw));
    const sub=el('span','fin-sub',(x.a.org?x.a.org+' · ':'')+x.a.name+(t.pending?' · pending':''));
    if(t.amount<0)sub.appendChild(finKindTag(t,kind,cx.redraw));
    else if(t.amount>0)sub.appendChild(finIncomeTag(t,stmtIncomeKind(t,x.a,cx.d.kinds),cx.redraw));
    if(cat)sub.appendChild(fpCatSelect(t,cat,cx));
    what.appendChild(sub);
    if(cx.bought[t.id])what.appendChild(finOrderEl(cx.bought[t.id]));
  }
  r.appendChild(what);
  r.appendChild(el('span','fin-amt'+(t.amount<0?'':' pos'),(t.amount>0?'+':'')+finMoney(t.amount,x.a.currency)));
  return r;
}

/* ── Bills ── */
function fpRecurring(host,cx){
  const d=cx.d, cur=cx.cur;
  const subs=subscriptionCheck(cx.txs,d.kinds), deals=discountCheck(cx.txs,finWho(cx.txs));
  const tiles=el('div','fin-tiles');
  [['Bills each month',finMoney(cx.costs.fixedTotal,cur)],['Over a year',finMoney(cx.costs.fixedTotal*12,cur)],
    ['Subscriptions',finMoney(subs.total,cur)+'/mo']].forEach(function(p){
    const t=el('div','fin-tile'); t.appendChild(el('span','mono fin-label',p[0])); t.appendChild(el('b',null,p[1])); tiles.appendChild(t);
  });
  host.appendChild(tiles);
  const grid=el('div','fp-grid'), main=el('div','fp-col'), side=el('div','fp-col');
  main.appendChild(fpCalendarCard(cx));
  main.appendChild(finSubsCard(subs,cur,deals));
  side.appendChild(finFixedChart(cx.costs,cur)); // what's next by date is on the calendar and on Overview
  grid.appendChild(main); grid.appendChild(side); host.appendChild(grid);
}
// this month, each bill on its day: ticked once it has come, otherwise on the day it usually does
function fpCalendarCard(cx){
  const now=new Date(), y=now.getFullYear(), m=now.getMonth(), cur=cx.cur;
  const rows=recurringMonth(cx.d.accounts,cx.d.kinds), byDay={};
  rows.forEach(function(r){ (byDay[r.day]=byDay[r.day]||[]).push(r); });
  const c=fpCard(now.toLocaleDateString(undefined,{month:'long',year:'numeric'}));
  const paid=rows.filter(function(r){ return r.paid; }), left=rows.filter(function(r){ return !r.paid; });
  const sum=function(l){ return l.reduce(function(s,r){ return s+r.amount; },0); };
  c.appendChild(el('p','fin-note',rows.length?paid.length+' paid ('+finMoney(sum(paid),cur)+'), '+left.length+' to come ('+finMoney(sum(left),cur)+').'
    :'No monthly bills found yet. Tag a charge as fixed in Transactions and it shows here.'));
  const cal=el('div','fp-cal');
  for(let i=0;i<7;i++)cal.appendChild(el('span','mono fp-dow',new Date(2023,0,1+i).toLocaleDateString(undefined,{weekday:'short'})));
  for(let i=0;i<new Date(y,m,1).getDay();i++)cal.appendChild(el('span','fp-day blank'));
  const len=new Date(y,m+1,0).getDate();
  for(let day=1;day<=len;day++){
    const cell=el('div','fp-day'+(day===now.getDate()?' today':'')+(day<now.getDate()?' past':''));
    cell.appendChild(el('span','fp-day-n',String(day)));
    const list=byDay[day]||[];
    list.forEach(function(r){ cell.appendChild(el('span','fp-chip'+(r.paid?' paid':''),r.name)); });
    if(list.length)cell.title=list.map(function(r){ return r.name+': '+finMoney(r.amount,cur)+(r.paid?' (paid)':''); }).join('\n');
    cal.appendChild(cell);
  }
  c.appendChild(cal);
  return c;
}

/* ── Spending ── */
function fpSpending(host,cx){
  const d=cx.d, cur=cx.cur, months=spendMonths(d.accounts), thisMonth=months[months.length-1];
  const month=months.indexOf(fin.spendMonth)!==-1?fin.spendMonth:thisMonth, at=months.indexOf(month);
  const pager=el('div','fp-pager');
  const step=function(label,to,name){
    const b=el('button','ghost fp-step',label); b.disabled=to<0||to>=months.length; b.setAttribute('aria-label',name);
    b.addEventListener('click',function(){ fin.spendMonth=months[to]; cx.redraw(); });
    return b;
  };
  pager.appendChild(step('‹',at-1,'The month before')); pager.appendChild(el('h3',null,fpMonthLabel(month))); pager.appendChild(step('›',at+1,'The month after'));
  host.appendChild(pager);
  const m=spendMonth(d.accounts,d.kinds,month);
  const grid=el('div','fp-grid'), main=el('div','fp-col'), side=el('div','fp-col');
  main.appendChild(fpRingCard(m,cx));
  // money in and out by month is under More; what's bought besides bills is the ring above
  side.appendChild(fpSummaryCard(m,cx,month===thisMonth));
  side.appendChild(fpBudgetCard(m,cx,month===thisMonth));
  side.appendChild(fpMerchantsCard(m,cx));
  side.appendChild(fpLargestCard(m,cx));
  grid.appendChild(main); grid.appendChild(side); host.appendChild(grid);
}
// the month on a ring, a slice per category; each category opens to its charges
function fpRingCard(m,cx){
  const cur=cx.cur, c=fpCard('Where it went');
  if(!m.cats.length){ c.appendChild(el('p','fin-note','Nothing spent in '+fpMonthLabel(m.month)+'.')); return c; }
  const wrap=el('div','fp-ring-wrap'), ring=el('div','fp-ring');
  const NS='http://www.w3.org/2000/svg', R=70, C=2*Math.PI*R;
  const svg=document.createElementNS(NS,'svg'); svg.setAttribute('viewBox','0 0 180 180'); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Spending by category in '+fpMonthLabel(m.month));
  let off=0; const gap=m.cats.length>1?1.5:0;
  m.cats.forEach(function(k){
    const len=k.pct/100*C, seg=document.createElementNS(NS,'circle');
    seg.setAttribute('cx',90); seg.setAttribute('cy',90); seg.setAttribute('r',R); seg.setAttribute('fill','none'); seg.setAttribute('stroke',fpColor(k.name)); seg.setAttribute('stroke-width',22);
    seg.setAttribute('stroke-dasharray',Math.max(0.5,len-gap)+' '+(C-Math.max(0.5,len-gap))); seg.setAttribute('stroke-dashoffset',-off); seg.setAttribute('transform','rotate(-90 90 90)');
    const title=document.createElementNS(NS,'title'); title.textContent=k.name+': '+finMoney(k.total,cur)+' ('+Math.round(k.pct)+'%)'; seg.appendChild(title);
    svg.appendChild(seg); off+=len;
  });
  ring.appendChild(svg);
  const mid=el('div','fp-ring-mid'); mid.appendChild(el('b',null,finCompact(m.total,cur))); mid.appendChild(el('span','mono fin-label','spent')); ring.appendChild(mid);
  wrap.appendChild(ring);
  const list=el('div','fp-cats');
  m.cats.forEach(function(k){
    const det=el('details','fp-cat-row'), sum=el('summary');
    sum.appendChild(fpSwatch(fpColor(k.name)));
    sum.appendChild(el('span','fp-cat-name',k.name));
    sum.appendChild(el('span','mono fp-pct',Math.round(k.pct)+'%'));
    sum.appendChild(el('span','fin-amt',finMoney(k.total,cur)));
    det.appendChild(sum);
    // drawn when opened: a month can hold hundreds of charges
    det.addEventListener('toggle',function(){
      if(!det.open||det.querySelector('.fin-txs'))return;
      const box=el('div','fin-txs');
      k.items.forEach(function(x){ box.appendChild(fpTxRow(x,cx,false)); });
      det.appendChild(box);
    });
    list.appendChild(det);
  });
  wrap.appendChild(list); c.appendChild(wrap);
  return c;
}
// money in, bills, everything else and what's left, from the income statement's column for that month
function fpSummaryCard(m,cx,thisMonth){
  const cur=cx.cur, c=fpCard(thisMonth?'This month so far':'The month');
  const s=incomeStatement(cx.d.accounts,cx.d.kinds,Date.now(),5), n=new Date(), keys=[];
  for(let i=5;i>=0;i--)keys.push(monthKey(new Date(n.getFullYear(),n.getMonth()-i,1)));
  const i=keys.indexOf(m.month);
  const rows=i<0?[['Bills',m.fixed],['Everything else',m.variable]]
    :[['Income',s.incomeTotal[i],'pos'],['Bills',s.fixedTotal[i]],['Everything else',s.variableTotal[i]],['Left over',s.net[i],s.net[i]<0?'neg':'pos','total']];
  rows.forEach(function(p){
    const r=el('div','fin-acct'+(p[3]?' fp-total':'')); r.appendChild(el('span',null,p[0])); r.appendChild(el('span','fin-amt'+(p[2]?' '+p[2]:''),finMoney(p[1],cur))); c.appendChild(r);
  });
  if(i>=0)c.appendChild(el('p','fin-note','Transfers and card payments don’t count.'));
  return c;
}
function fpBudgetCard(m,cx,thisMonth){
  const cur=cx.cur, budget=spendBudget(cx.d.kinds), c=fpCard('Budget');
  if(budget)c.appendChild(fpBudgetBar(m,budget,cur,thisMonth));
  else c.appendChild(el('p','fin-note','Set a monthly amount to see what’s left.'));
  const row=el('div','fin-row'), inp=finInput('number','Monthly budget'); inp.min='0'; inp.step='1'; inp.inputMode='decimal'; inp.setAttribute('aria-label','Monthly budget'); if(budget)inp.value=String(budget);
  const save=el('button','btn-accent',budget?'Change':'Set');
  const go=function(){ const v=Math.round(Number(inp.value)*100)/100; fpMark('budget:month',v>0?String(v):null,cx); };
  save.addEventListener('click',go); inp.addEventListener('keydown',function(e){ if(e.key==='Enter')go(); });
  row.appendChild(inp); row.appendChild(save);
  if(budget){ const off=el('button','ghost mono','remove'); off.addEventListener('click',function(){ fpMark('budget:month',null,cx); }); row.appendChild(off); }
  c.appendChild(row);
  return c;
}
function fpMerchantsCard(m,cx){
  const cur=cx.cur, c=fpCard('Where you spent most');
  if(!m.merchants.length)c.appendChild(el('p','fin-note','Nothing here yet.'));
  m.merchants.slice(0,8).forEach(function(x){
    const r=el('div','fin-acct');
    const who=el('span','fin-desc'); who.appendChild(el('span',null,x.name)); who.appendChild(el('span','fin-sub',x.count+(x.count===1?' charge':' charges')));
    r.appendChild(who); r.appendChild(el('span','fin-amt',finMoney(x.total,cur))); c.appendChild(r);
  });
  return c;
}
function fpLargestCard(m,cx){
  const c=fpCard('Biggest purchases'), list=el('div','fin-txs');
  if(!m.largest.length)list.appendChild(el('p','fin-note','Nothing here yet.'));
  m.largest.forEach(function(x){ list.appendChild(fpTxRow(x,cx,true)); });
  c.appendChild(list);
  return c;
}

/* ── Transactions ── */
function fpTransactions(host,cx){
  const d=cx.d;
  const filt=el('div','fin-row fp-filters');
  const q=finInput('search','Search transactions…'); q.value=fin.query; q.setAttribute('aria-label','Search transactions');
  const pick=function(first,opts,value,name){
    const s=el('select','fin-input fin-select'); s.setAttribute('aria-label',name);
    const o=el('option',null,first); o.value=''; s.appendChild(o);
    opts.forEach(function(p){ const e=el('option',null,p[1]); e.value=p[0]; s.appendChild(e); });
    s.value=value||''; return s;
  };
  const sel=pick('All accounts',d.accounts.map(function(a){ return [a.id,(a.org?a.org+' · ':'')+a.name]; }),fin.account,'Account');
  const catSel=pick('All categories',SPEND_NAMES.map(function(n){ return [n,n]; }),fin.cat,'Category');
  filt.appendChild(q); filt.appendChild(sel); filt.appendChild(catSel);
  host.appendChild(filt);
  const mail=d.csv?null:finMailLine(d.mail); if(mail)host.appendChild(mail);
  const count=el('p','fin-note'); host.appendChild(count);
  const list=el('div','fin-card fin-txs'); host.appendChild(list);
  const more=el('button','ghost mono','show more'); host.appendChild(more);
  const catOf=function(x){ const k=x.t.amount<0?cx.costs.kindOf(x.t):null; return k&&k!=='skip'?spendCategory(x.t,d.kinds):''; };
  // everything a search can find in a row: the names, the category, and what was bought with it
  const findable=function(x){
    const b=cx.bought[x.t.id];
    return [x.t.description,x.t.bank,x.t.memo,catOf(x)].concat(b?[b.order.title].concat(b.order.items.map(function(it){ return it.name; })):[]).join('\n').toLowerCase();
  };
  const drawList=function(){
    list.textContent='';
    const words=fin.query.toLowerCase();
    const rows=cx.all.filter(function(x){ return (!fin.account||x.a.id===fin.account)&&(!fin.cat||catOf(x)===fin.cat)&&(!words||findable(x).indexOf(words)!==-1); });
    const out=rows.reduce(function(s,x){ return x.t.amount<0?s-x.t.amount:s; },0);
    count.textContent=rows.length+(rows.length===1?' transaction':' transactions')+(fin.cat||words?' · '+finMoney(out,cx.cur)+' out':'');
    rows.slice(0,fin.shown).forEach(function(x){ list.appendChild(fpTxRow(x,cx,false)); });
    if(!rows.length)list.appendChild(el('p','fin-note','No transactions match.'));
    more.hidden=rows.length<=fin.shown;
  };
  q.addEventListener('input',function(){ fin.query=q.value.trim(); fin.shown=50; drawList(); });
  sel.addEventListener('change',function(){ fin.account=sel.value; fin.shown=50; drawList(); });
  catSel.addEventListener('change',function(){ fin.cat=catSel.value; fin.shown=50; drawList(); });
  more.addEventListener('click',function(){ fin.shown+=100; drawList(); });
  drawList();
}

/* ── Net worth: the top of More ── */
function fpWorth(host,cx){
  const d=cx.d, cur=cx.cur, w=worthOf(d.accounts);
  const hero=el('div','fin-card fp-card fp-hero');
  hero.appendChild(el('div','mono fin-label','Net worth'));
  hero.appendChild(el('div','fp-big'+(w.net<0?' over':''),finMoney(w.net,cur)));
  const first=w.days[0], was=first?first.assets-first.debts:w.net, diff=w.net-was;
  if(w.days.length>1&&Math.abs(diff)>=0.005)hero.appendChild(el('span','fp-pill '+(diff>0?'good':'bad'),finMoney(Math.abs(diff),cur)+(diff>0?' up':' down')+' over the last '+w.days.length+' days'));
  host.appendChild(hero);
  const grid=el('div','fp-grid'), main=el('div','fp-col'), side=el('div','fp-col');
  main.appendChild(finWorthChart(d.accounts,cur));
  if(!d.csv)main.appendChild(finStocksCard(cur)); // a CSV has no holdings
  // accounts by bank
  const accts=fpCard('Accounts by bank'), byOrg={};
  d.accounts.forEach(function(a){ (byOrg[a.org||'Other']=byOrg[a.org||'Other']||[]).push(a); });
  Object.keys(byOrg).sort().forEach(function(org){
    accts.appendChild(el('div','mono fin-label fin-org',org));
    byOrg[org].forEach(function(a){
      const r=el('div','fin-acct'); r.appendChild(el('span',null,a.name));
      const amt=el('span','fin-amt'+(a.balance<0?' neg':''),finMoney(a.balance,a.currency));
      if(a.available!=null&&a.available!==a.balance)amt.title='available: '+finMoney(a.available,a.currency);
      r.appendChild(amt); accts.appendChild(r);
    });
  });
  side.appendChild(accts);
  const debts=finDebtsCard(d,cur); if(debts)side.appendChild(debts);
  grid.appendChild(main); grid.appendChild(side); host.appendChild(grid);
}

/* ── More: net worth, money in and out by month, the statements, EBT, and the connection settings ── */
function fpMore(host,cx){
  fpWorth(host,cx);
  const rest=el('div','fp-rest'); host.appendChild(rest); host=rest;
  host.appendChild(finInOutChart(cx.d,cx.cur));
  host.appendChild(finStatements(cx.d,cx.cur,cx.redraw));
  host.appendChild(finEbtCard(cx.d)); // off: one line to turn it on (grocery-list.js ebtOn)
  // made once: an open one (a pairing code on the screen) stays as it is when the page draws again
  if(typeof cx.folds==='function')cx.folds=cx.folds();
  cx.folds.forEach(function(f){ host.appendChild(f); });
}

const FP_DRAW={dashboard:fpDashboard,recurring:fpRecurring,spending:fpSpending,transactions:fpTransactions,more:fpMore};
