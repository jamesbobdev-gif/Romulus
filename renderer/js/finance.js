/* Finance tab: his bank accounts through SimpleFIN, read-only. On the computer main/finance.js keeps them
   encrypted behind his passphrase; on the phone mobile/finance-phone.js keeps its own copy (paired from the
   computer with a QR code) behind his fingerprint. Both answer the same finance* calls (finApi). Bank text is shown with textContent only, never as HTML, and this page
   drops its copy of the data when he leaves the tab or it locks.
   This file is the start of it: which screen to draw, the helpers every Finance file uses, and the unlocked page's
   top bar. The screens before unlock are in finance-setup.js and finance-pair.js, the cards in finance-charts.js,
   finance-stocks-card.js, finance-statement-tables.js, finance-ebt-card.js and finance-subs.js, the pages in finance-pages.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const fin={ data:null, query:'', account:'', cat:'', shown:50, busy:false, msg:'', msgErr:false };
// SimpleFIN through the computer or the phone when there is one; CSV files (finance-csv.js) everywhere else,
// or when he picked CSV files over SimpleFIN (remembered on this device)
const finNative=window.desktop&&window.desktop.financeStatus?window.desktop:(window.phoneFinance||null);
function finUseCsv(){ try{ return !finNative||localStorage.getItem('finance.source')==='csv'; }catch(e){ return !finNative; } }
if(window.csvFinance&&finNative&&finNative.financeScreen)window.csvFinance.financeScreen=finNative.financeScreen; // still hidden from screenshots
let finApi=finUseCsv()?(window.csvFinance||null):finNative;
function finSwitchSource(csv){
  try{ if(csv)localStorage.setItem('finance.source','csv'); else localStorage.removeItem('finance.source'); }catch(e){}
  finApi=finUseCsv()?(window.csvFinance||null):finNative; fin.data=null; finSay(''); renderFinance();
}
if(window.csvFinance)window.csvFinance.onFinanceLocked(function(){ if(finApi===window.csvFinance){ fin.data=null; fin.allowCapture=false; if(state.activeTab==='finance')renderFinance(); } });
if(finApi)$('tabFinance').hidden=false; // Settings > Tabs (tab-picker.js) can still switch it off
if(finNative){
  // SimpleFIN's own lock and update events count only while it's the one showing
  finNative.onFinanceLocked(function(){ if(finApi!==finNative)return; fin.data=null; fin.allowCapture=false; if(state.activeTab==='finance')renderFinance(); });
  // purchase emails came in (or it started or stopped looking): drawn again, search and filter kept
  if(finNative.onFinanceUpdated)finNative.onFinanceUpdated(function(what){ if(what==='mail')finSyncSoon(); if(finApi===finNative&&state.activeTab==='finance'&&fin.data&&!fin.busy)renderFinance(); });
  // the phone: back in the app on a locked Finance tab → the fingerprint prompt again
  if(finNative.phone)document.addEventListener('visibilitychange',function(){
    if(document.hidden||finApi!==finNative)return;
    const inFlight=fin.unlocking&&Date.now()-fin.unlocking<15000; // some phones hide the page under the prompt itself
    if(state.activeTab==='finance'&&!fin.data&&!fin.invalidated&&!inFlight){ fin.autoAsked=false; renderFinance(); }
  });
}
function financeLeave(){ fin.allowCapture=false; if(finApi&&finApi.financeScreen&&fin.screen){ fin.screen=false; finApi.financeScreen(false); } if(typeof finStopStocks==='function')finStopStocks(); fin.autoAsked=false; fin.data=null; fin.query=''; fin.stockQuery=''; fin.account=''; fin.cat=''; fin.spendMonth=null; fin.shown=50; fin.msg=''; const v=$('financeView'); if(v){ v.textContent=''; v.classList.remove('fp-on'); } }

function finMoney(n,cur){
  try{ return new Intl.NumberFormat(undefined,{style:'currency',currency:cur||'USD'}).format(n); }catch(e){ return (n<0?'-':'')+'$'+Math.abs(n).toFixed(2); }
}
function finAgo(ms){
  if(!ms)return 'not updated yet';
  const m=Math.round((Date.now()-ms)/60000);
  return m<1?'updated just now':m<60?'updated '+m+' min ago':m<48*60?'updated '+Math.round(m/60)+' h ago':'updated '+Math.round(m/1440)+' days ago';
}
function finDate(sec){ return sec?new Date(sec*1000).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'pending'; }
function finSay(msg,isErr){ fin.msg=msg||''; fin.msgErr=!!isErr; }
function finMsgEl(){ const p=el('p','fin-msg'+(fin.msgErr?' err':''),fin.msg); p.hidden=!fin.msg; return p; }
function finInput(type,placeholder,id){
  const i=el('input','fin-input'); i.type=type; i.placeholder=placeholder; i.autocomplete=type==='password'?'new-password':'off'; i.spellcheck=false; if(id)i.id=id; return i;
}

async function renderFinance(){
  const v=$('financeView'); if(!v||!finApi)return;
  // a refresh or unlock that finished after he left the tab: nothing to draw, and no turning capture back off-limits
  // (that left the whole app hidden from screenshots until he went back to Finance)
  if(state.activeTab!=='finance')return;
  // on screen: shut out screenshots, screen sharing and screen-reading AI (Recall, Copilot, Gemini, Circle to Search)
  // (unless he let Claude see it for now: finCaptureFold, until it locks or he leaves the tab)
  if(finApi.financeScreen&&!fin.screen&&!fin.allowCapture){ fin.screen=true; finApi.financeScreen(true); }
  let st; try{ st=await finApi.financeStatus(); }catch(e){ v.textContent=''; v.appendChild(el('p','empty','Finance isn’t available.')); return; }
  if(state.activeTab!=='finance')return;
  v.classList.remove('fp-on'); // the pages' wider layout (drawFinMain puts it back)
  if(!st.setUp)return drawFinSetup(v,st);
  if(!st.unlocked){ fin.data=null; return drawFinLocked(v,st); }
  const d=await finApi.financeData();
  if(state.activeTab!=='finance')return;
  if(d.locked){ fin.data=null; return drawFinLocked(v,st); }
  fin.data=d; drawFinMain(v);
  finSyncLook(); // his other devices' changes (finance-sync.js)
}

// an Agent order under the charge that paid for it: the first few items, the rest on a tap
function finOrderEl(m){
  const o=m.order, box=el('details','fin-order'+(m.sure?'':' maybe'));
  const line=function(it){ return (it.qty&&it.qty>1?it.qty+'× ':'')+it.name+(it.price?' · '+(typeof it.price==='number'?finMoney(it.price):it.price):''); };
  const what=o.email?(m.sure?'From your email: ':'Maybe from your email: '):(m.sure?'Agent order: ':'Maybe the Agent order: ');
  const count=o.items.length?' ('+o.items.length+(o.items.length===1?' item':' items')+')':o.total?' ('+finMoney(o.total)+', '+finDate(o.at/1000)+')':'';
  box.appendChild(el('summary',null,what+o.title+count));
  if(!o.items.length){ box.classList.add('bare'); return box; }
  const ul=el('ul','fin-items');
  o.items.forEach(function(it){ ul.appendChild(el('li',null,line(it))); });
  box.appendChild(ul);
  box.open=o.items.length<=3;
  return box;
}

// how the purchase-email look is doing: a quiet line at the top of Transactions, where the receipts it finds are matched to the rows
function finMailLine(m){
  if(!m)return null;
  const p=el('p','fin-note fin-mail');
  if(m.phone)p.textContent='Read on your computer.';
  else if(m.busy)p.textContent='Reading purchase emails…';
  else if(m.off){
    const a=el('a',null,'Connect Gmail'); a.href='#'; a.addEventListener('click',function(e){ e.preventDefault(); openSettingsAt('calGroup','gcalSection'); });
    p.appendChild(a); p.appendChild(document.createTextNode(' in Settings → Calendar & email to match receipts to these.'));
  }
  else if(m.error)p.textContent='Purchase emails: '+m.error;
  else p.textContent=m.last?'Receipts from Gmail, '+finAgo(m.last).replace('updated ','checked ')+'.':'Receipts from Gmail: not read yet.';
  return p;
}

/* any section folds up to its title, with a one-line summary while it's folded. Open to start, now that each sits on its own
   page (finance-pages.js), unless it asks to start closed (openFirst false); remembered on this computer */
function finOpen(id,openFirst){ try{ const v=localStorage.getItem('finShow.'+id); return v==null?openFirst!==false:v!=='0'; }catch(e){ return openFirst!==false; } }
function finFoldable(card,id,title,summary,openFirst){
  const h=card.querySelector(':scope > h3'); if(h)h.remove();
  const body=el('div','fin-fold-body');
  while(card.firstChild)body.appendChild(card.firstChild);
  let open=finOpen(id,openFirst);
  const t=el('button','fin-fold-title');
  const chev=el('span','fin-chev'); chev.innerHTML='<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  t.appendChild(chev); t.appendChild(el('h3',null,title));
  const sum=el('span','fin-amt fin-fold-sum',summary||'');
  t.appendChild(sum);
  const show=function(){
    body.hidden=!open; chev.classList.toggle('open',open); sum.hidden=open||!summary; t.setAttribute('aria-expanded',String(open));
    if(open)body.querySelectorAll('.fin-line').forEach(function(h){ if(h._draw)h._draw(); }); // charts drawn while folded had no width
  };
  t.addEventListener('click',function(){ open=!open; try{ localStorage.setItem('finShow.'+id,open?'1':'0'); }catch(e){} show(); });
  show();
  card.appendChild(t); card.appendChild(body);
  return card;
}

// on a charge: how it counts; a tap moves every charge from that payee to the next kind
function finKindTag(t,kind,redraw){
  const b=el('button','mono fin-kind '+kind,FIN_KINDS[kind]);
  const key=costKey(t);
  b.title='Counts as '+FIN_KINDS[kind]+'. Tap to change it for every charge from “'+key+'”.';
  b.addEventListener('click',async function(e){
    e.stopPropagation();
    const next=kind==='fixed'?'variable':kind==='variable'?'skip':'fixed';
    const r=await finApi.financeSetKind(key,next).catch(function(err){ return {ok:false,error:err.message}; });
    if(!r.ok){ if(r.error==='locked'){ fin.data=null; renderFinance(); } return; }
    fin.data.kinds=r.kinds; redraw(); finSyncSoon();
  });
  return b;
}

// on money in: whether it counts as income; a tap changes it for everything in from that payee
function finIncomeTag(t,kind,redraw){
  const b=el('button','mono fin-kind '+(kind==='income'?'fixed':'skip'),kind==='income'?'income':'not income');
  const key='in:'+costKey(t);
  b.title=(kind==='income'?'Counts as income':'Doesn’t count as income (money moving between your accounts)')+'. Tap to change it for everything in from “'+costKey(t)+'”.';
  b.addEventListener('click',async function(e){
    e.stopPropagation();
    const r=await finApi.financeSetKind(key,kind==='income'?'skip':'income').catch(function(err){ return {ok:false,error:err.message}; });
    if(!r.ok){ if(r.error==='locked'){ fin.data=null; renderFinance(); } return; }
    fin.data.kinds=r.kinds; if(redraw)redraw(); finSyncSoon();
  });
  return b;
}

/* Claude (or anyone helping him with the app) can see this page in screenshots, for now: screen capture is
   let through until Finance locks or he leaves the tab, then shut out again. Shut out is the normal state. */
function finCaptureFold(){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono',fin.allowCapture?'screenshots: on for now':'let me take screenshots'));
  fold.appendChild(el('p','fin-note',fin.allowCapture
    ?'Screenshots on until Finance locks.'
    :'Hidden from screenshots and screen sharing.'));
  const b=el('button',fin.allowCapture?'ghost mono':'btn-accent',fin.allowCapture?'hide it again':'Let me take screenshots');
  b.addEventListener('click',async function(){
    fin.allowCapture=!fin.allowCapture;
    fin.screen=!fin.allowCapture;
    await finApi.financeScreen(!fin.allowCapture);
    renderFinance();
  });
  fold.appendChild(b);
  return fold;
}

// Windows Hello on or off (on: the key is kept, sealed by Windows, for Hello to open; off: deleted)
function finHelloFold(on){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono','windows hello: '+(on?'on':'off')));
  fold.appendChild(el('p','fin-note',on?'Your passphrase still works.'
    :'Open with PIN, fingerprint or face.'));
  const b=el('button',on?'ghost mono':'btn-accent',on?'turn off':'Turn on Windows Hello');
  b.addEventListener('click',async function(){
    b.disabled=true;
    const r=await finApi.financeSetHello(!on).catch(function(e){ return {ok:false,error:e.message}; });
    finSay(r.ok?(!on?'Windows Hello will open Finance next time.':'Only your passphrase opens Finance now.'):r.error,!r.ok);
    fin.data.hello=r.hello; renderFinance();
  });
  fold.appendChild(b);
  return fold;
}

/* ── unlocked: balances, this month, transactions ── */
function drawFinMain(v){
  const d=fin.data; v.textContent=''; v.classList.remove('fp-on');
  const bar=el('div','fin-bar');
  bar.appendChild(el('span','mono fin-ago',d.csv?'from CSV files · '+finAgo(d.fetchedAt).replace('updated','last added'):finAgo(d.fetchedAt)));
  const refresh=el('button','ghost mono',d.csv?'add a csv':fin.busy?'refreshing…':'refresh'); refresh.disabled=fin.busy;
  refresh.addEventListener('click',async function(){
    if(d.csv){ fin.csvOpen=true; fpSetPage('more'); drawFinMain(v); const f=v.querySelector('.fin-csv-fold'); if(f){ f.open=true; f.scrollIntoView({block:'center'}); } return; }
    fin.busy=true; drawFinMain(v);
    const r=await finApi.financeRefresh().catch(function(e){ return {ok:false,error:e.message}; });
    fin.busy=false; finSay(r.ok?'':r.error,!r.ok); renderFinance(); if(r.ok)finSyncSoon();
  });
  const lockBtn=el('button','ghost mono','lock');
  lockBtn.addEventListener('click',async function(){ finSay(''); await finApi.financeLock(); fin.data=null; renderFinance(); });
  bar.appendChild(refresh); bar.appendChild(lockBtn);
  // January and February: last year's look back, money included (year-review-view.js)
  const reviewYear=reviewYearFor(Date.now());
  if(reviewYear){ const yb=el('button','ghost mono','your '+reviewYear); yb.addEventListener('click',function(){ openReview({year:reviewYear}); }); bar.insertBefore(yb,refresh); }
  v.appendChild(bar);
  if(fin.reviewAfterUnlock){ const y=fin.reviewAfterUnlock; fin.reviewAfterUnlock=null; setTimeout(function(){ if(fin.data)openReview({year:y,noStory:true}); },0); } // he unlocked from the review's money card
  v.appendChild(finMsgEl());
  (d.errors||[]).forEach(function(m){ v.appendChild(el('p','fin-msg err','From your bank: '+m)); });
  if(fin.syncNeed&&!d.csv&&finApi.financeAdoptShare)v.appendChild(finSyncKeyFold());
  if(d.csv&&!d.accounts.length){ v.appendChild(el('p','empty','No accounts yet. Add a CSV file from your bank.')); const f=finCsvFold(d); f.classList.add('fin-csv-fold'); f.open=true; v.appendChild(f); v.appendChild(finForgetFold('remove Finance from here','This deletes the bank data saved here.')); return; }
  if(!d.accounts.length){ v.appendChild(el('p','empty',d.fetchedAt?'SimpleFIN didn’t send any accounts.':'Nothing downloaded yet. Press refresh.')); return; }

  // the pages (finance-pages.js): Dashboard, Recurring, Spending, Transactions, Net worth, More.
  // In the first account's currency; SimpleFIN gives card debt as a negative balance
  v.classList.add('fp-on');
  finPages(v,d,d.accounts[0].currency,function(){
    const folds=[];
    if(d.csv){ const f=finCsvFold(d); f.classList.add('fin-csv-fold'); folds.push(f); }
    if(finApi.financeScreen)folds.push(finCaptureFold());
    if(finApi.financeSetHello)folds.push(finHelloFold(d.hello));
    if(finApi.financeSharePayload)folds.push(finShareFold());
    if(fin.phoneShareNeed&&finApi.financeMakeShareBox)folds.push(finPhoneShareFold());
    folds.push(d.csv?finForgetFold('remove Finance from here','This deletes the bank data from your CSV files saved here. You can add the files again.'):finApi.phone?finForgetFold('remove Finance from this phone','This deletes Finance from this phone only. You can pair again from the computer.')
      :finForgetFold('connection settings','Forgetting deletes the saved bank data and up to a year of history from this computer. You’d connect again with a new SimpleFIN token, starting over at 90 days.'));
    return folds;
  });
}
