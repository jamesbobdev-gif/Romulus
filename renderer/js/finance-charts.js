/* Finance tab charts, drawn from numbers the other finance-*.js files work out: assets and debts over time
   (finance-worth.js), the fixed and variable costs (finance-costs.js), money in and out by month
   (finance-statements.js), and the Debts card (finance-insights.js debtPlan). Bank text goes in with
   textContent only.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── assets and debts (finance-worth.js) ── */
const FIN_ASSET='#2742C8', FIN_DEBT='#C4651A'; // checked together: colorblind-safe, 3:1 on the card
function finCompact(n,cur){
  const a=Math.abs(n);
  if(a<1000)return finMoney(Math.round(n),cur).replace(/\.00$/,'');
  try{ return new Intl.NumberFormat(undefined,{style:'currency',currency:cur||'USD',notation:'compact',maximumFractionDigits:1}).format(n); }catch(e){ return '$'+Math.round(n/1000)+'K'; }
}
function finWorthChart(accounts,cur){
  const w=worthOf(accounts);
  const box=el('div','fin-card fin-chart fin-worth');
  box.appendChild(el('h3',null,'Assets and debts'));
  box.appendChild(el('p','fin-note','Net worth '+finMoney(w.net,cur)+': what’s in your accounts minus what you owe on cards and loans.'));
  const legend=el('div','fin-legend');
  [['Assets',w.assetTotal,FIN_ASSET],['Debts',w.debtTotal,FIN_DEBT]].forEach(function(p){
    const k=el('span','fin-key'); const sw=el('span','fin-swatch'); sw.style.background=p[2];
    k.appendChild(sw); k.appendChild(el('span',null,p[0]+' ')); k.appendChild(el('b',null,finMoney(p[1],cur))); legend.appendChild(k);
  });
  box.appendChild(legend);
  if(w.days.length>1){
    const host=el('div','fin-line'); box.appendChild(host);
    const tip=el('div','fin-tip'); tip.hidden=true; host.appendChild(tip);
    const draw=function(){ const width=host.clientWidth; if(width>0)finWorthLine(host,tip,w.days,width,cur); };
    host._draw=draw; setTimeout(draw,0);
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(draw).observe(host);
  }
  // each account, on its side
  const cols=el('div','fin-worth-cols');
  [['What you have',w.assets,FIN_ASSET],['What you owe',w.debts,FIN_DEBT]].forEach(function(p){
    const col=el('div');
    col.appendChild(el('div','mono fin-label fin-org',p[0]));
    if(!p[1].length)col.appendChild(el('p','fin-note','Nothing here.'));
    const top=Math.max.apply(null,p[1].map(function(a){ return a.value; }).concat([1]));
    p[1].forEach(function(a){
      const r=el('div','fin-hbar'); r.title=(a.org?a.org+' · ':'')+a.name+': '+finMoney(a.value,cur);
      r.appendChild(el('span','fin-hbar-name',a.name));
      const track=el('span','fin-hbar-track'), b=el('span','fin-hbar-fill');
      b.style.width=Math.max(2,a.value/top*100)+'%'; b.style.background=p[2]; track.appendChild(b); r.appendChild(track);
      r.appendChild(el('span','fin-amt',finMoney(a.value,cur)));
      col.appendChild(r);
    });
    cols.appendChild(col);
  });
  box.appendChild(cols);
  return finFoldable(box,'worth','Assets and debts','Assets '+finCompact(w.assetTotal,cur)+' · Debts '+finCompact(w.debtTotal,cur)); // the net is on the tile above
}
// the two lines over the days, with a hairline grid and a hover readout
function finWorthLine(host,tip,days,width,cur){
  const NS='http://www.w3.org/2000/svg', H=170, L=52, R=10, T=10, B=22;
  const old=host.querySelector('svg'); if(old)old.remove();
  const svg=document.createElementNS(NS,'svg'); svg.setAttribute('width',width); svg.setAttribute('height',H); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Assets and debts over the last '+days.length+' days');
  const mk=function(tag,attrs){ const n=document.createElementNS(NS,tag); Object.keys(attrs).forEach(function(k){ n.setAttribute(k,attrs[k]); }); svg.appendChild(n); return n; };
  const top=Math.max.apply(null,days.map(function(d){ return Math.max(d.assets,d.debts); }).concat([1]));
  const step=Math.pow(10,Math.floor(Math.log10(top/2))); const tick=[1,2,2.5,5,10].map(function(m){ return m*step; }).find(function(s){ return top/s<=3; })||step*10;
  const ymax=Math.ceil(top/tick)*tick;
  const x=function(i){ return L+(width-L-R)*(days.length===1?0:i/(days.length-1)); };
  const y=function(v){ return T+(H-T-B)*(1-v/ymax); };
  for(let v=0;v<=ymax+0.01;v+=tick){
    mk('line',{x1:L,x2:width-R,y1:y(v),y2:y(v),class:'fin-grid'});
    mk('text',{x:L-6,y:y(v)+3,'text-anchor':'end',class:'fin-axis'}).textContent=finCompact(v,cur);
  }
  [0,Math.floor((days.length-1)/2),days.length-1].forEach(function(i,k){
    mk('text',{x:x(i),y:H-6,'text-anchor':k===0?'start':k===2?'end':'middle',class:'fin-axis'}).textContent=finDate(days[i].at/1000);
  });
  [['assets',FIN_ASSET],['debts',FIN_DEBT]].forEach(function(s){
    mk('polyline',{points:days.map(function(d,i){ return x(i)+','+y(d[s[0]]); }).join(' '),fill:'none',stroke:s[1],'stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'});
  });
  const last=days.length-1;
  [['assets',FIN_ASSET],['debts',FIN_DEBT]].forEach(function(s){ mk('circle',{cx:x(last),cy:y(days[last][s[0]]),r:4,fill:s[1],class:'fin-dot'}); });
  // hover: a hairline at the nearest day, a dot on each line, the numbers in a box
  const cross=mk('line',{y1:T,y2:H-B,class:'fin-cross',visibility:'hidden'});
  const dots=[FIN_ASSET,FIN_DEBT].map(function(c){ return mk('circle',{r:4,fill:c,class:'fin-dot',visibility:'hidden'}); });
  const hit=mk('rect',{x:L,y:0,width:Math.max(0,width-L-R),height:H,fill:'transparent'});
  hit.addEventListener('mousemove',function(e){
    const rx=e.clientX-svg.getBoundingClientRect().left;
    const i=Math.max(0,Math.min(last,Math.round((rx-L)/(width-L-R)*last)));
    const d=days[i], cx=x(i);
    cross.setAttribute('x1',cx); cross.setAttribute('x2',cx); cross.setAttribute('visibility','visible');
    [d.assets,d.debts].forEach(function(v,k){ dots[k].setAttribute('cx',cx); dots[k].setAttribute('cy',y(v)); dots[k].setAttribute('visibility','visible'); });
    tip.textContent='';
    tip.appendChild(el('b',null,finDate(d.at/1000)));
    tip.appendChild(el('span',null,'Assets '+finMoney(d.assets,cur)));
    tip.appendChild(el('span',null,'Debts '+finMoney(d.debts,cur)));
    tip.appendChild(el('span',null,'Net '+finMoney(d.assets-d.debts,cur)));
    tip.hidden=false;
    tip.style.left=Math.min(Math.max(0,cx+10),width-tip.offsetWidth)+'px';
  });
  hit.addEventListener('mouseleave',function(){ tip.hidden=true; cross.setAttribute('visibility','hidden'); dots.forEach(function(c){ c.setAttribute('visibility','hidden'); }); });
  host.insertBefore(svg,tip);
}

/* ── the cost charts ── */
const FIN_KINDS={fixed:'fixed',variable:'variable',skip:'not spending'};
// fixed: each monthly bill as a bar, biggest first; the small ones fold into one
function finFixedChart(c,cur){
  const box=el('div','fin-card fin-chart');
  box.appendChild(el('h3',null,'Fixed costs'));
  box.appendChild(el('p','fin-note',c.fixed.length?'About '+finMoney(c.fixedTotal,cur)+' a month in bills that come back every month.':'No monthly bills found yet. Tag a charge as fixed in Transactions.'));
  const rows=c.fixed.slice(0,8);
  if(c.fixed.length>8){ const rest=c.fixed.slice(8); rows.push({name:rest.length+' smaller bills',monthly:rest.reduce(function(s,f){ return s+f.monthly; },0),many:rest}); }
  const top=Math.max.apply(null,rows.map(function(f){ return f.monthly; }).concat([1]));
  rows.forEach(function(f){
    const r=el('div','fin-hbar');
    r.title=f.many?f.many.map(function(x){ return x.name+': '+finMoney(x.monthly,cur); }).join('\n'):f.name+': about '+finMoney(f.monthly,cur)+' a month, last charged '+finDate(f.last/1000);
    r.appendChild(el('span','fin-hbar-name',f.name));
    const track=el('span','fin-hbar-track'), b=el('span','fin-hbar-fill');
    b.style.width=Math.max(2,f.monthly/top*100)+'%'; track.appendChild(b); r.appendChild(track);
    r.appendChild(el('span','fin-amt',finMoney(f.monthly,cur)));
    if(!f.many){ r.classList.add('has-cancel'); r.appendChild(finCancelButton(f.name)); } // the Agent cancels it (same button as Subscriptions)
    box.appendChild(r);
  });
  return finFoldable(box,'fixed','Fixed costs',c.fixed.length?finMoney(c.fixedTotal,cur)+'/mo':'');
}
// variable: what everything else came to, month by month; this month is still going
function finVariableChart(c,cur){
  const box=el('div','fin-card fin-chart');
  box.appendChild(el('h3',null,'Variable costs'));
  const full=c.months.filter(function(m){ return !m.partial&&m.total>0; });
  const avg=full.length?full.reduce(function(s,m){ return s+m.total; },0)/full.length:0;
  box.appendChild(el('p','fin-note',avg?'Everything else you bought: about '+finMoney(avg,cur)+' in a usual month.':'Everything else you bought, month by month.'));
  const top=Math.max.apply(null,c.months.map(function(m){ return m.total; }).concat([1]));
  const peak=c.months.reduce(function(p,m){ return m.total>p.total?m:p; },c.months[0]);
  const cols=el('div','fin-cols');
  c.months.forEach(function(m){
    const col=el('div','fin-col'+(m.partial?' partial':''));
    col.title=m.label+(m.partial?' so far':'')+': '+finMoney(m.total,cur);
    const stack=el('div','fin-col-plot');
    if(m.partial||m===peak)stack.appendChild(el('span','fin-col-val',finMoney(Math.round(m.total),cur).replace(/\.00$/,'')+(m.partial?' so far':'')));
    const b=el('span','fin-col-fill'); b.style.height=(m.total?Math.max(2,m.total/top*100):0)+'%'; stack.appendChild(b);
    col.appendChild(stack);
    col.appendChild(el('span','mono fin-col-label',m.label));
    cols.appendChild(col);
  });
  box.appendChild(cols);
  return finFoldable(box,'variable','Variable costs',avg?finMoney(avg,cur)+'/mo':'');
}
// money in and out (the income statement's totals), this month and the 5 before it, side by side; starts folded
function finInOutChart(d,cur){
  const s=incomeStatement(d.accounts,d.kinds,Date.now(),5);
  const box=el('div','fin-card fin-chart');
  box.appendChild(el('h3',null,'In and out by month'));
  box.appendChild(el('p','fin-note','Transfers and card payments don’t count.'));
  const legend=el('div','fin-legend');
  [['In',FIN_ASSET],['Out',FIN_DEBT]].forEach(function(p){
    const k=el('span','fin-key'); const sw=el('span','fin-swatch'); sw.style.background=p[1];
    k.appendChild(sw); k.appendChild(el('span',null,p[0])); legend.appendChild(k);
  });
  box.appendChild(legend);
  const top=Math.max.apply(null,s.incomeTotal.concat(s.expenseTotal,[1]));
  const cols=el('div','fin-cols fin-cols-pair');
  s.cols.forEach(function(c,i){
    const inV=Math.max(0,s.incomeTotal[i]), outV=Math.max(0,s.expenseTotal[i]);
    const col=el('div','fin-col'+(c.partial?' partial':''));
    col.title=c.label+(c.partial?' so far':'')+': in '+finMoney(inV,cur)+', out '+finMoney(outV,cur);
    const plot=el('div','fin-col-plot fin-col-pair');
    [[inV,FIN_ASSET],[outV,FIN_DEBT]].forEach(function(p){
      const bar=el('div','fin-col-bar');
      bar.appendChild(el('span','fin-col-val',finCompact(p[0],cur)));
      const b=el('span','fin-col-fill'); b.style.background=p[1]; b.style.height=(p[0]?Math.max(2,p[0]/top*100):0)+'%';
      bar.appendChild(b); plot.appendChild(bar);
    });
    col.appendChild(plot);
    col.appendChild(el('span','mono fin-col-label',c.label+(c.partial?' so far':'')));
    cols.appendChild(col);
  });
  box.appendChild(cols);
  const now=s.cols.length-1;
  return finFoldable(box,'inout','In and out by month','this month: in '+finCompact(s.incomeTotal[now],cur)+' · out '+finCompact(s.expenseTotal[now],cur));
}
/* Debts (finance-insights.js debtPlan): each card and loan, what it charged in interest, the yearly rate that
   works out to, and how long the usual payment takes to clear it. Highest rate first: extra money there saves
   the most interest. Only arithmetic on what the bank sent, so the rate and months are "about" */
function finDebtsCard(d,cur){
  const p=debtPlan(d.accounts,d.kinds);
  if(!p.debts.length)return null;
  const box=el('div','fin-card fin-chart');
  box.appendChild(el('h3',null,'Debts'));
  box.appendChild(el('p','fin-note',p.interestMonth>0
    ?'You paid '+finMoney(p.interestMonth,cur)+' in interest last month ('+finMoney(p.interestYear,cur)+' over the last year).'
      +(p.first?' '+p.first+' costs the most: any extra you pay there saves the most interest.':'')
    :'No interest charged in the last month.'+(p.interestYear>0?' '+finMoney(p.interestYear,cur)+' over the last year.':'')));
  p.debts.forEach(function(x){
    const r=el('div','fin-debt');
    const who=el('span','fin-desc'); who.appendChild(el('b',null,x.name));
    const bits=[];
    if(x.rate)bits.push('about '+x.rate.toFixed(1)+'% a year');
    if(x.interestMonth>0)bits.push(finMoney(x.interestMonth,cur)+' interest last month');
    else if(x.interest)bits.push('accrues interest');
    if(x.due)bits.push('due '+finDate(new Date(x.due+'T12:00:00').getTime()/1000));
    if(bits.length)who.appendChild(el('span','fin-sub',bits.join(' · ')));
    who.appendChild(el('span','fin-sub',x.monthlyPay?(x.months?'At your usual '+finMoney(x.monthlyPay,cur)+' a month: paid off in about '+x.months+(x.months===1?' month':' months')+(x.interestLeft>0?', about '+finMoney(x.interestLeft,cur)+' more interest':''):'Your usual '+finMoney(x.monthlyPay,cur)+' a month doesn’t keep up with the interest.'):'No payments in the last 3 months.'));
    r.appendChild(who);
    r.appendChild(el('span','fin-amt neg',finMoney(x.owed,cur)));
    box.appendChild(r);
  });
  const owed=p.debts.reduce(function(s,x){ return s+x.owed; },0);
  return finFoldable(box,'debts','Debts',finMoney(owed,cur)+(p.interestMonth>0?' · '+finMoney(p.interestMonth,cur)+' interest/mo':''));
}
