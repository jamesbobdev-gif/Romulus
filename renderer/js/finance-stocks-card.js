/* Finance tab, the Stocks card: live prices from main/finance-stocks.js asked again every minute while the tab
   is open, the holdings table (sorted, with the average cost he typed where the brokerage sends none), the
   line over the chosen range, the portfolio mix, and saving the holdings as a spreadsheet.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── live stocks (main/finance-stocks.js): asked again every minute while the tab is open ── */
let finStockTimer=null;
function finStopStocks(){ clearInterval(finStockTimer); finStockTimer=null; }
function finStocksCard(cur){
  const box=el('div','fin-card fin-chart fin-stocks');
  box.appendChild(finStocksTitle(box,null,cur));
  const wait=el('div','fin-stocks-body'); wait.hidden=!finStocksOpen(); wait.appendChild(el('p','fin-note','Loading prices…')); box.appendChild(wait);
  const load=async function(force){
    const s=await finApi.financeStocks(!!force).catch(function(e){ return {error:e.message,rows:[]}; });
    if(!box.isConnected)return; // the tab was drawn again meanwhile: its new card has its own timer
    if(s.locked){ finStopStocks(); fin.data=null; if(state.activeTab==='finance')renderFinance(); return; }
    finDrawStocks(box,s,cur,load);
  };
  load(false);
  finStopStocks();
  finStockTimer=setInterval(function(){ if(state.activeTab!=='finance'||!fin.data)return finStopStocks(); load(false); },60000);
  return box;
}
function finSigned(n,cur){ return (n>0?'+':n<0?'−':'')+finMoney(Math.abs(n),cur); }
/* average cost per share he typed, for holdings the brokerage sends no cost for: kept on this computer only */
function finStockKey(r){ return r.symbol||'name:'+(r.name||''); }
function finStockAvgs(){ try{ return JSON.parse(localStorage.getItem('finStockAvgCost')||'{}')||{}; }catch(e){ return {}; } }
function finStockGainTotal(list){
  const avgs=finStockAvgs(); let cost=0, gain=0, any=false;
  list.forEach(function(r){ const g=holdingGain(r,avgs[finStockKey(r)]); if(g.cost!=null){ any=true; cost+=g.cost; gain+=g.gain; } });
  return any?{cost:cost,gain:gain}:null;
}
// the gain cell turns into a box for the average cost per share; Enter saves, empty clears, Escape puts it back
function finStockCostInput(cell,r,avgs,done){
  const key=finStockKey(r);
  const inp=el('input','fin-input fin-cost-input'); inp.type='number'; inp.min='0'; inp.step='any';
  inp.placeholder='Avg cost/share'; inp.value=avgs[key]||''; inp.setAttribute('aria-label','Average cost per share for '+(r.symbol||r.name));
  cell.textContent=''; cell.appendChild(inp); inp.focus(); inp.select();
  let gone=false;
  const save=function(keep){
    if(gone)return; gone=true; inp.dataset.done='1';
    if(keep){
      const v=parseFloat(inp.value), all=finStockAvgs();
      if(v>0)all[key]=v; else delete all[key];
      try{ localStorage.setItem('finStockAvgCost',JSON.stringify(all)); }catch(e){}
    }
    done();
  };
  inp.addEventListener('click',function(e){ e.stopPropagation(); });
  inp.addEventListener('keydown',function(e){ e.stopPropagation(); if(e.key==='Enter')save(true); else if(e.key==='Escape')save(false); });
  inp.addEventListener('blur',function(){ save(true); });
}
// the card folds up to its title line (which then shows the total and today's move); closed to start, like the other sections; remembered on this computer
function finStocksOpen(){ try{ const v=localStorage.getItem('finStocksOpen'); return v==null?false:v!=='0'; }catch(e){ return false; } }
function finStocksTitle(box,s,cur){
  const open=finStocksOpen();
  const t=el('button','fin-fold-title');
  t.setAttribute('aria-expanded',String(open));
  const chev=el('span','fin-chev'+(open?' open':'')); chev.innerHTML='<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'; t.appendChild(chev);
  t.appendChild(el('h3',null,'Stocks'));
  if(!open&&s&&s.held){
    t.appendChild(el('span','fin-amt',finMoney(s.total,cur)));
    if(s.rows.some(function(r){ return r.live; }))t.appendChild(el('span','fin-amt fin-delta '+(s.changePct>=0?'up':'down'),(s.changePct>=0?'▲ ':'▼ ')+Math.abs(s.changePct).toFixed(2)+'%'));
  }
  t.addEventListener('click',function(){
    try{ localStorage.setItem('finStocksOpen',open?'0':'1'); }catch(e){}
    if(s)finDrawStocks(box,s,cur); else{ const b=box.querySelector('.fin-stocks-body'); if(b)b.hidden=open; box.replaceChild(finStocksTitle(box,s,cur),t); }
  });
  return t;
}
function finDrawStocks(box,s,cur,load){
  const typing=document.activeElement&&document.activeElement.id==='finStockSearch'; // the minute's refresh keeps him typing
  const costBox=box.querySelector('.fin-cost-input');
  if(costBox&&document.activeElement===costBox&&!costBox.dataset.done)return; // typing a cost: the minute's refresh waits for the next one
  box.textContent='';
  box.appendChild(finStocksTitle(box,s,cur));
  const body=el('div','fin-stocks-body'); body.hidden=!finStocksOpen(); box.appendChild(body);
  if(!s.held){
    body.appendChild(el('p','fin-note','No stocks came from SimpleFIN. Connect your brokerage on bridge.simplefin.org, then press refresh.'));
    return;
  }
  const when=s.at?new Date(s.at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'';
  const live=s.rows.some(function(r){ return r.live; });
  body.appendChild(el('p','fin-note'+(s.error?' fin-msg err':''),s.error||(live?'Live from Yahoo Finance · price at '+when+(new Date(s.at).toDateString()!==new Date().toDateString()?' on '+finDate(s.at/1000):''):'Values from your brokerage, as SimpleFIN last sent them.')+(s.warning&&!s.error?' '+s.warning:'')));
  // the headline: what it's all worth, today's move, and the gain since bought
  const head=el('div','fin-stock-head');
  head.appendChild(el('b','fin-stock-total',finMoney(s.total,cur)));
  if(live){
    const ch=el('span','fin-delta '+(s.change>=0?'up':'down'),(s.change>=0?'▲ ':'▼ ')+finSigned(s.change,cur)+' ('+(s.changePct>=0?'+':'−')+Math.abs(s.changePct).toFixed(2)+'%) today');
    head.appendChild(ch);
  }
  const allGain=finStockGainTotal(s.rows);
  if(allGain)head.appendChild(el('span','fin-sub',finSigned(allGain.gain,cur)+(allGain.cost>0?' ('+(allGain.gain>=0?'+':'−')+Math.abs(allGain.gain/allGain.cost*100).toFixed(1)+'%)':'')+' since bought'));
  body.appendChild(head);
  // the line: one point a day over 3 months, 6 months or a year (his pick, remembered on this computer)
  const ranges=[['3m','3 months',3],['6m','6 months',6],['1y','1 year',12]];
  let range='6m'; try{ range=localStorage.getItem('finStockRange')||'6m'; }catch(e){}
  const pick=ranges.find(function(r){ return r[0]===range; })||ranges[1];
  const from=new Date(); from.setMonth(from.getMonth()-pick[2]); from.setHours(0,0,0,0);
  const pts=(s.days||[]).filter(function(p){ return p[0]>=from.getTime(); });
  const views=el('div','fin-views');
  ranges.forEach(function(r){
    const b=el('button','ghost mono'+(r===pick?' on':''),r[1]);
    b.addEventListener('click',function(){ try{ localStorage.setItem('finStockRange',r[0]); }catch(e){} finDrawStocks(box,s,cur,load); });
    views.appendChild(b);
  });
  if(pts.length>1){
    const first=pts[0][1], diff=pts[pts.length-1][1]-first;
    views.appendChild(el('span','fin-delta fin-range '+(diff>=0?'up':'down'),(diff>=0?'▲ ':'▼ ')+finSigned(diff,cur)+(first?' ('+(diff>=0?'+':'−')+Math.abs(diff/first*100).toFixed(1)+'%)':'')+' over '+pick[1]));
  }
  body.appendChild(views);
  if(pts.length>1){
    const host=el('div','fin-line'); body.appendChild(host);
    const tip=el('div','fin-tip'); tip.hidden=true; host.appendChild(tip);
    const draw=function(){ const w=host.clientWidth; if(w>0)finStockLine(host,tip,pts,w,cur,false); };
    host._draw=draw; setTimeout(draw,0);
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(draw).observe(host);
  } else body.appendChild(el('p','fin-note','Yahoo Finance didn’t send prices for this yet.'));
  // each holding: searchable by ticker or name, sorted by size or by its move over the window above
  const holdBox=el('div','fin-holdings-fold');
  const short={'3m':'3M','6m':'6M','1y':'1Y'}[pick[0]];
  // the average cost he typed for a holding the brokerage sent no cost for (this computer only, like the rest of Finance's look)
  const avgs=finStockAvgs();
  const rows=s.rows.map(function(r){
    const d=(r.days||[]).filter(function(p){ return p[0]>=from.getTime(); });
    const first=d.length?d[0][1]:0, now=r.live?r.price:d.length?d[d.length-1][1]:0;
    const g=holdingGain(r,avgs[finStockKey(r)]);
    return {r:Object.assign({},r,{cost:g.cost,gain:g.gain}),pct:first&&now?(now/first-1)*100:null,gainPct:g.gainPct,typed:g.typed};
  });
  const filt=el('div','fin-row');
  const q=finInput('search','Search tickers…'); q.value=fin.stockQuery||''; q.id='finStockSearch';
  const sel=el('select','fin-input fin-select');
  [['value','Largest position'],['dayGain','Biggest gain today'],['dayLoss','Biggest loss today'],['gain','Biggest % gain ('+short+')'],['loss','Biggest % loss ('+short+')'],['gainAmt','Biggest gain since bought'],['lossAmt','Biggest loss since bought'],['gainPct','Biggest % gain since bought'],['lossPct','Biggest % loss since bought']].forEach(function(o){ const opt=el('option',null,o[1]); opt.value=o[0]; sel.appendChild(opt); });
  let sort='value'; try{ sort=localStorage.getItem('finStockSort')||'value'; }catch(e){}
  sel.value=sort; if(!sel.value)sel.value='value';
  const dl=el('button','ghost mono fin-sheet-dl','Spreadsheet');
  dl.title='Download your holdings as a spreadsheet';
  dl.addEventListener('click',function(){ finSaveStocksSheet(rows,short,cur,s.at); });
  filt.appendChild(q); filt.appendChild(sel); filt.appendChild(dl);
  holdBox.appendChild(filt);
  const table=el('div','fin-holdings');
  holdBox.appendChild(table);
  const drawRows=function(){
    table.textContent='';
    const headRow=el('div','fin-hold head');
    const heads=['','Shares','Price','Today',short,'Value','Gain','Gain %'];
    // Today, the window and the two Gain headers flip between biggest gain and biggest loss on each press; Value sorts by size
    const sorts={3:['dayGain','dayLoss'],4:['gain','loss'],5:['value'],6:['gainAmt','lossAmt'],7:['gainPct','lossPct']};
    heads.forEach(function(h,i){
      const keys=sorts[i];
      if(!keys)return headRow.appendChild(el('span','mono fin-label',h));
      const on=keys.indexOf(sel.value);
      const b=el('button','mono fin-label fin-sort'+(on>=0?' on':''),h+(on<0?'':on===1?' ▴':' ▾'));
      b.title=keys.length>1?(on===0?'Showing biggest gain first. Press for biggest loss':'Sort by biggest gain'):'Sort by largest position';
      b.addEventListener('click',function(){ sel.value=keys[on===0&&keys[1]?1:0]; try{ localStorage.setItem('finStockSort',sel.value); }catch(e){} drawRows(); });
      headRow.appendChild(b);
    });
    table.appendChild(headRow);
    const words=(fin.stockQuery||'').toLowerCase();
    const shown=rows.filter(function(x){ return !words||((x.r.symbol||'')+' '+(x.r.name||'')).toLowerCase().includes(words); });
    // no prices for the window (or no live price for today): last, whichever way it's sorted
    const day=function(x){ return x.r.live&&x.r.changePct!=null?x.r.changePct:null; };
    const by=sel.value==='gain'?function(x){ return x.pct==null?-Infinity:x.pct; }:sel.value==='loss'?function(x){ return x.pct==null?-Infinity:-x.pct; }
      :sel.value==='dayGain'?function(x){ return day(x)==null?-Infinity:day(x); }:sel.value==='dayLoss'?function(x){ return day(x)==null?-Infinity:-day(x); }
      :sel.value==='gainAmt'?function(x){ return x.r.gain==null?-Infinity:x.r.gain; }:sel.value==='lossAmt'?function(x){ return x.r.gain==null?-Infinity:-x.r.gain; }
      :sel.value==='gainPct'?function(x){ return x.gainPct==null?-Infinity:x.gainPct; }:sel.value==='lossPct'?function(x){ return x.gainPct==null?-Infinity:-x.gainPct; }
      :function(x){ return x.r.value; };
    shown.sort(function(a,b){ return by(b)-by(a); });
    if(!shown.length)table.appendChild(el('p','fin-note','No holding matches “'+fin.stockQuery+'”.'));
    shown.forEach(function(x){
      const r=x.r, row=el('div','fin-hold');
      const who=el('span','fin-desc'); who.appendChild(el('b',null,r.symbol||r.name)); if(r.symbol&&r.name)who.appendChild(el('span','fin-sub',r.name));
      row.appendChild(who);
      // a sliver of a coin keeps its first digits instead of rounding to 0
      row.appendChild(el('span','fin-amt',String(r.shares&&Math.abs(r.shares)<0.001?Number(r.shares.toPrecision(3)):Math.round(r.shares*1000)/1000)));
      row.appendChild(el('span','fin-amt',finMoney(r.price,cur)));
      row.appendChild(el('span','fin-amt fin-delta '+(!r.live?'':r.changePct>=0?'up':'down'),r.live?(r.changePct>=0?'▲ ':'▼ ')+Math.abs(r.changePct).toFixed(2)+'%':'—'));
      row.appendChild(el('span','fin-amt fin-delta '+(x.pct==null?'':x.pct>=0?'up':'down'),x.pct==null?'—':(x.pct>=0?'▲ ':'▼ ')+Math.abs(x.pct).toFixed(1)+'%'));
      row.appendChild(el('span','fin-amt fin-hold-value',finMoney(r.value,cur)));
      // no cost from the brokerage: press the gain to type the average cost per share (and again to change or clear it)
      const gainCell=el('span','fin-amt fin-delta '+(r.gain==null?'':r.gain>=0?'up':'down'),r.gain==null?'Add cost':finSigned(r.gain,cur));
      if(r.gain==null||x.typed){
        gainCell.classList.add('fin-cost-edit'); gainCell.tabIndex=0; gainCell.setAttribute('role','button');
        gainCell.title=r.gain==null?'Your brokerage sent no cost for this. Press to type your average cost per share':'From the average cost you typed. Press to change it';
        const open=function(){ finStockCostInput(gainCell,r,avgs,function(){ finDrawStocks(box,s,cur,load); }); };
        gainCell.addEventListener('click',open);
        gainCell.addEventListener('keydown',function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } });
      }
      row.appendChild(gainCell);
      row.appendChild(el('span','fin-amt fin-delta '+(x.gainPct==null?'':x.gainPct>=0?'up':'down'),x.gainPct==null?'—':(x.gainPct>=0?'▲ ':'▼ ')+Math.abs(x.gainPct).toFixed(1)+'%'));
      // on a phone the header row hides and each number carries its own label (styles.css)
      Array.prototype.forEach.call(row.children,function(c,i){ if(i)c.dataset.label=heads[i]; });
      table.appendChild(row);
    });
  };
  drawRows();
  q.addEventListener('input',function(){ fin.stockQuery=q.value.trim(); drawRows(); });
  sel.addEventListener('change',function(){ try{ localStorage.setItem('finStockSort',sel.value); }catch(e){} drawRows(); });
  if(typing)setTimeout(function(){ q.focus(); q.setSelectionRange(q.value.length,q.value.length); },0);
  body.appendChild(finFoldable(holdBox,'holdings','Holdings',s.rows.length+(s.rows.length===1?' holding':' holdings'),true));
  const mix=portfolioMix(s.rows);
  if(mix.total>0)body.appendChild(finMixFold(mix,cur));
  body.appendChild(el('p','fin-note','Prices from Yahoo Finance. Only tickers are sent.'));
}
/* every holding as a spreadsheet (stocksCsv, finance-insights.js). The computer asks where to save it
   (main/downloads.js); the phone hands it to the Share menu */
function finSaveStocksSheet(rows,short,cur,at){
  const csv=stocksCsv(rows,short,cur);
  const d=new Date(at||Date.now());
  const title='Stocks '+dayKey(d);
  const say=function(m){ if(typeof pasteToast==='function')pasteToast(m); };
  if(window.desktop&&window.desktop.saveSheet){
    window.desktop.saveSheet(title,csv).then(function(r){
      if(r&&r.ok)say('Saved to '+r.path);
      else if(r&&!r.canceled)say('Couldn’t save it: '+(r.error||'something went wrong'));
    });
    return;
  }
  const file=new File(['﻿'+csv],title+'.csv',{type:'text/csv'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){ navigator.share({files:[file],title:title}).catch(function(){}); return; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(file); a.download=file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(a.href); },5000);
}
/* Portfolio mix (finance-insights.js): what the stocks add up to by sector, industry, holding, or stocks vs
   funds, as bars with each one's share. Sectors come from Yahoo's search, sent only the ticker */
function finMixFold(mix,cur){
  const box=el('div','fin-holdings-fold');
  const views=[['sectors','Sector'],['industries','Industry'],['holdings','Holding'],['types','Stocks vs funds']];
  let pick='sectors'; try{ pick=localStorage.getItem('finMixView')||'sectors'; }catch(e){}
  if(!mix[pick])pick='sectors';
  const bar=el('div','fin-views'), note=el('p','fin-note'), bars=el('div','fin-mix');
  const draw=function(){
    bar.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on',b.dataset.v===pick); });
    const list=mix[pick], rows=list.slice(0,10);
    if(list.length>10){ const rest=list.slice(10); rows.push({name:rest.length+' more',value:rest.reduce(function(s,x){ return s+x.value; },0),pct:rest.reduce(function(s,x){ return s+x.pct; },0),many:rest}); }
    const top=list[0];
    // bars against the longest row shown, "42 more" included, so none runs past the card
    const most=Math.max.apply(null,rows.map(function(x){ return x.value; }).concat([1e-9]));
    note.textContent=pick==='holdings'?'Your biggest holding, '+top.name+', is '+top.pct.toFixed(1)+'% of your stocks.'
      :pick==='types'?'Funds spread across many companies.'
      :'“Unknown”: Yahoo had no data.';
    bars.textContent='';
    rows.forEach(function(x){
      const r=el('div','fin-hbar');
      r.title=x.many?x.many.map(function(m){ return m.name+': '+finMoney(m.value,cur)+' ('+m.pct.toFixed(1)+'%)'; }).join('\n'):x.name+': '+finMoney(x.value,cur);
      r.appendChild(el('span','fin-hbar-name',x.name));
      const track=el('span','fin-hbar-track'), f=el('span','fin-hbar-fill');
      f.style.width=Math.max(2,x.value/most*100)+'%'; track.appendChild(f); r.appendChild(track);
      r.appendChild(el('span','fin-amt',x.pct.toFixed(1)+'%'));
      bars.appendChild(r);
    });
  };
  views.forEach(function(v){
    const b=el('button','ghost mono',v[1]); b.dataset.v=v[0];
    b.addEventListener('click',function(){ pick=v[0]; try{ localStorage.setItem('finMixView',pick); }catch(e){} draw(); });
    bar.appendChild(b);
  });
  box.appendChild(bar); box.appendChild(note); box.appendChild(bars);
  draw();
  return finFoldable(box,'mix','Portfolio mix',mix.sectors.length+(mix.sectors.length===1?' sector':' sectors'),true);
}
// one line, its range zoomed to the values (a portfolio moves a little in a day), with a hover readout
function finStockLine(host,tip,pts,width,cur,today){
  const NS='http://www.w3.org/2000/svg', H=160, L=58, R=10, T=10, B=22;
  const old=host.querySelector('svg'); if(old)old.remove();
  const svg=document.createElementNS(NS,'svg'); svg.setAttribute('width',width); svg.setAttribute('height',H); svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Stocks value '+(today?'today':'by day'));
  const mk=function(tag,attrs){ const n=document.createElementNS(NS,tag); Object.keys(attrs).forEach(function(k){ n.setAttribute(k,attrs[k]); }); svg.appendChild(n); return n; };
  const vals=pts.map(function(p){ return p[1]; });
  let lo=Math.min.apply(null,vals), hi=Math.max.apply(null,vals);
  if(hi-lo<1){ hi+=1; lo-=1; }
  const pad=(hi-lo)*0.1; lo-=pad; hi+=pad;
  const t0=pts[0][0], t1=pts[pts.length-1][0];
  const x=function(t){ return L+(width-L-R)*(t1===t0?0:(t-t0)/(t1-t0)); };
  const y=function(v){ return T+(H-T-B)*(1-(v-lo)/(hi-lo)); };
  [lo+pad,(lo+hi)/2,hi-pad].forEach(function(v){
    mk('line',{x1:L,x2:width-R,y1:y(v),y2:y(v),class:'fin-grid'});
    mk('text',{x:L-6,y:y(v)+3,'text-anchor':'end',class:'fin-axis'}).textContent=finCompact(v,cur);
  });
  const lab=function(t){ return today?new Date(t).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):finDate(t/1000); };
  mk('text',{x:x(t0),y:H-6,'text-anchor':'start',class:'fin-axis'}).textContent=lab(t0);
  mk('text',{x:x(t1),y:H-6,'text-anchor':'end',class:'fin-axis'}).textContent=lab(t1);
  mk('polyline',{points:pts.map(function(p){ return x(p[0])+','+y(p[1]); }).join(' '),fill:'none',stroke:FIN_ASSET,'stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'});
  const lastP=pts[pts.length-1];
  mk('circle',{cx:x(lastP[0]),cy:y(lastP[1]),r:4,fill:FIN_ASSET,class:'fin-dot'});
  const cross=mk('line',{y1:T,y2:H-B,class:'fin-cross',visibility:'hidden'});
  const dot=mk('circle',{r:4,fill:FIN_ASSET,class:'fin-dot',visibility:'hidden'});
  const hit=mk('rect',{x:L,y:0,width:Math.max(0,width-L-R),height:H,fill:'transparent'});
  hit.addEventListener('mousemove',function(e){
    const t=t0+(e.clientX-svg.getBoundingClientRect().left-L)/(width-L-R)*(t1-t0);
    let best=pts[0]; pts.forEach(function(p){ if(Math.abs(p[0]-t)<Math.abs(best[0]-t))best=p; });
    const cx=x(best[0]);
    cross.setAttribute('x1',cx); cross.setAttribute('x2',cx); cross.setAttribute('visibility','visible');
    dot.setAttribute('cx',cx); dot.setAttribute('cy',y(best[1])); dot.setAttribute('visibility','visible');
    tip.textContent=''; tip.appendChild(el('b',null,lab(best[0]))); tip.appendChild(el('span',null,finMoney(best[1],cur)));
    tip.hidden=false; tip.style.left=Math.min(Math.max(0,cx+10),width-tip.offsetWidth)+'px';
  });
  hit.addEventListener('mouseleave',function(){ tip.hidden=true; cross.setAttribute('visibility','hidden'); dot.setAttribute('visibility','hidden'); });
  host.insertBefore(svg,tip);
}
