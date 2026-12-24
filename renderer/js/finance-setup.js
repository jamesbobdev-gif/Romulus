/* Finance tab before it's unlocked: every screen that gets him in. The SimpleFIN link shared with his other
   computers through the :finance sync row, the first-time setup (a SimpleFIN token or CSV files, and a
   passphrase), joining from another computer's passphrase, pairing on the phone, the locked screen, and the
   fold that forgets everything. finance.js renderFinance picks which one to draw.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── his other computers (main/finance.js finance:shareBox): the SimpleFIN link, sealed under his Finance
   passphrase, kept in the <personal key>:finance sync row. Connecting or unlocking here puts it there; a computer
   on the same sync that isn't connected yet offers it, and opens it with that passphrase. No bank data goes.
   Phones too (mobile/finance-phone.js, renderer/js/finance-share.js): a phone opens it the same way, and a phone
   paired with a code can fill an empty row under a passphrase he picks there (finPhoneShareFold).
   Next to the link in that row goes the data itself, sealed under the link's key (finance-sync.js finSyncData), so
   every device shows the same history, marks, EBT balance and purchases. ── */
function finShareProfile(){
  const p=syncState.cfg&&syncState.cfg.personal;
  return finApi===finNative&&finNative&&finNative.financeShareBox&&validProfile(p)?{url:p.url,key:p.key,syncKey:p.syncKey+':finance'}:null;
}
async function finShareUp(){
  try{
    if(syncState.ready)await syncState.ready;
    const p=finShareProfile(); if(!p)return;
    const r=await finNative.financeShareBox();
    // a phone paired with a code has no copy: if the row is empty too, it offers to make one (finPhoneShareFold)
    if(r&&r.none){
      const row=await syncPullRow(p), theirs=row.doc&&row.doc.box, need=!theirs;
      if(need!==!!fin.phoneShareNeed){ fin.phoneShareNeed=need; if(state.activeTab==='finance'&&fin.data&&!fin.busy)renderFinance(); }
      if(theirs)finSyncNeed(theirs); // a computer's copy is there: its passphrase, typed here once, keeps this phone in step
      return;
    }
    if(!r||!r.ok)return;
    let row=await syncPullRow(p);
    const theirs=row.doc&&row.doc.box;
    // another device's passphrase locks the row: this one asks for it once (finSyncKeyFold) rather than taking the row over
    if(theirs&&stableJson(theirs)!==stableJson(r.box))return finSyncNeed(theirs);
    if(!theirs){ await syncPushDoc(p,{v:1,box:r.box}); row={doc:{v:1,box:r.box}}; }
    await finSyncData(p,row);
  }catch(e){} // sync down or the row not allowed yet: the other computers connect with a token, as before
}
async function finShareDown(){
  try{
    if(syncState.ready)await syncState.ready;
    const p=finShareProfile(); if(!p)return null;
    const row=await syncPullRow(p);
    return row.doc&&row.doc.box||null;
  }catch(e){ return null; }
}
// forgetting on a computer drops the shared copy too; a computer still connected puts it back when it next unlocks
async function finShareClear(){
  try{ const p=finShareProfile(); if(p)await syncPushDoc(p,{v:1,box:null}); }catch(e){}
}

/* ── first time: SimpleFIN setup token + a passphrase (on the phone: pairing with the computer) ── */
function drawFinSetup(v,st){
  if(finApi.csv)return drawFinCsvSetup(v,st);
  if(finApi.phone&&!finApi.financeSetupShared)return drawFinPair(v);
  if(fin.shared===undefined){ // asked once a visit: is another computer already connected?
    fin.shared=null;
    finShareDown().then(function(box){ fin.shared=box; if(box&&state.activeTab==='finance'&&!fin.busy)renderFinance(); });
  }
  if(fin.shared&&!fin.tokenInstead)return drawFinJoin(v,st);
  if(finApi.phone)return drawFinPair(v);
  if(!fin.setupPick)return drawFinIntro(v);
  v.textContent='';
  const box=el('div','fin-card fin-setup');
  box.appendChild(el('h3',null,'Connect your bank accounts'));
  box.appendChild(finCodeJoinFold(v,st,function(){ drawFinSetup(v,st); }));
  const steps=el('ol','fin-steps');
  ['Make an account at bridge.simplefin.org (about $15 a year) and connect your banks there.',
   'On SimpleFIN, choose New connection and copy the setup token.',
   'Paste it below and pick a passphrase. Your bank data is encrypted with it on this computer.'].forEach(function(t){ steps.appendChild(el('li',null,t)); });
  box.appendChild(steps);
  const link=el('button','ghost mono','open bridge.simplefin.org ↗');
  link.addEventListener('click',function(){ window.open('https://bridge.simplefin.org/','_blank'); });
  box.appendChild(link);
  const tok=finInput('password','SimpleFIN setup token');
  const p1=finInput('password','passphrase (at least '+st.minPassphrase+' characters)');
  const p2=finInput('password','passphrase again');
  [tok,p1,p2].forEach(function(i){ box.appendChild(i); });
  box.appendChild(el('p','fin-note','Nobody can reset the passphrase. Forget it and you connect again with a new token. SimpleFIN can only read your accounts.'));
  const go=el('button','btn-accent',fin.busy?'Connecting…':'Connect'); go.disabled=fin.busy;
  go.addEventListener('click',async function(){
    if(p1.value.length<st.minPassphrase){ finSay('Use at least '+st.minPassphrase+' characters for the passphrase.',true); return drawFinSetup(v,st); }
    if(p1.value!==p2.value){ finSay('The two passphrases don’t match.',true); return drawFinSetup(v,st); }
    fin.busy=true; finSay(''); go.disabled=true; go.textContent='Connecting…';
    const r=await finApi.financeSetup(tok.value.trim(),p1.value).catch(function(e){ return {ok:false,error:e.message}; });
    tok.value=p1.value=p2.value=''; fin.busy=false;
    if(!r.ok){ finSay(r.error,true); return drawFinSetup(v,st); }
    fin.shared=undefined; fin.tokenInstead=false;
    finSay(r.warning||'',!!r.warning); renderFinance(); finShareUp();
  });
  box.appendChild(go);
  box.appendChild(finMsgEl());
  if(fin.shared){
    const back=el('button','ghost mono','use the connection from your other computer');
    back.addEventListener('click',function(){ fin.tokenInstead=false; finSay(''); renderFinance(); });
    box.appendChild(back);
  }
  box.appendChild(finCsvInstead());
  v.appendChild(box);
  tok.focus();
}
// another computer on this sync is connected: its passphrase opens the link here too
function drawFinJoin(v,st){
  v.textContent='';
  const box=el('div','fin-card fin-setup');
  const phone=!!finApi.phone;
  box.appendChild(el('h3',null,phone?'Your bank accounts are connected on another device':'Your bank accounts are connected on another computer'));
  box.appendChild(el('p','fin-note',phone
    ?'Type your Finance passphrase from your computer. This phone then shows the same accounts and opens Finance with your fingerprint. Checking can take half a minute.'
    :'Type your Finance passphrase from that computer to see the same accounts here.'));
  const pass=finInput('password','Finance passphrase');
  const go=el('button','btn-accent',fin.busy?'Connecting…':'Connect'); go.disabled=fin.busy;
  const join=async function(){
    if(!pass.value||fin.busy)return;
    fin.busy=true; finSay(phone?'Checking. This can take half a minute.':''); go.disabled=true; go.textContent='Connecting…';
    const r=await finNative.financeSetupShared(fin.shared,pass.value).catch(function(e){ return {ok:false,error:e.message}; });
    pass.value=''; fin.busy=false;
    if(!r.ok){ finSay(r.cancelled?'':r.error,!r.cancelled); return drawFinJoin(v,st); }
    fin.shared=undefined;
    finSay(r.warning||'',!!r.warning); renderFinance(); finShareUp();
  };
  pass.addEventListener('keydown',function(e){ if(e.key==='Enter')join(); });
  go.addEventListener('click',join);
  const row=el('div','fin-row'); row.appendChild(pass); row.appendChild(go); box.appendChild(row);
  box.appendChild(finMsgEl());
  if(!phone)box.appendChild(finCodeJoinFold(v,st,function(){ drawFinJoin(v,st); }));
  const other=el('button','ghost mono',phone?'scan or type a code instead':'connect with a new setup token instead');
  other.addEventListener('click',function(){ fin.tokenInstead=true; finSay(''); renderFinance(); });
  box.appendChild(other);
  box.appendChild(finCsvInstead());
  v.appendChild(box);
  pass.focus();
}
/* ── before either form: what Finance is, in a sentence, and the ways to start. The token, file and passphrase
   fields come after he picks one (fin.setupPick), so the tab never opens on a form. ── */
function drawFinIntro(v){
  v.textContent='';
  const box=el('div','fin-card fin-setup');
  box.appendChild(el('h3',null,'See your money in one place'));
  box.appendChild(el('p','fin-note','Balances, spending and bills from your bank accounts. It is locked with a passphrase you pick, and no cloud AI ever sees it.'));
  const opts=el('div','fin-intro-opts');
  const opt=function(name,line,csv){
    const b=el('button','fin-intro-opt'); b.type='button';
    b.appendChild(el('b',null,name)); b.appendChild(el('span',null,line));
    b.addEventListener('click',function(){ fin.setupPick=true; finSwitchSource(csv); });
    opts.appendChild(b);
  };
  if(finNative)opt('Connect my banks','Your accounts update on their own through SimpleFIN, a service that costs about $15 a year and can only read them.',false);
  if(window.csvFinance)opt(finNative?'Use files from my bank':'Add a file from my bank','Free. Download your transactions from your bank’s website and add the file here.',true);
  box.appendChild(opts);
  if(!finNative)box.appendChild(el('p','fin-note','For accounts that update on their own, use Romulus on your computer or Android phone.'));
  box.appendChild(finMsgEl());
  v.appendChild(box);
}
function finCsvInstead(){
  const b=el('button','ghost mono','no SimpleFIN? use CSV files from your bank instead');
  b.addEventListener('click',function(){ finSwitchSource(true); });
  return b;
}

/* ── CSV files (finance-csv.js): the first file and a passphrase; SimpleFIN pointed to for automatic updates ── */
function drawFinCsvSetup(v,st){
  if(!fin.setupPick)return drawFinIntro(v);
  v.textContent='';
  const box=el('div','fin-card fin-setup');
  box.appendChild(el('h3',null,'Add your bank accounts'));
  const auto=el('div','fin-csv-auto');
  auto.appendChild(el('b',null,'Updates by itself: SimpleFIN'));
  if(finNative){
    auto.appendChild(el('p','fin-note','Connect your banks through SimpleFIN (about $15 a year) and your accounts update on their own.'));
    const back=el('button','ghost mono','use SimpleFIN instead');
    back.addEventListener('click',function(){ finSwitchSource(false); });
    auto.appendChild(back);
  }else{
    auto.appendChild(el('p','fin-note','For accounts that update on their own, use Romulus on your computer or Android phone with SimpleFIN (about $15 a year).'));
  }
  box.appendChild(auto);
  box.appendChild(el('b',null,'Or from a CSV file'));
  const steps=el('ol','fin-steps');
  ['Download your transactions as a CSV file from your bank’s website.',
   'Choose the file below and name the account.',
   'Pick a passphrase. Your bank data is encrypted with it and kept only on this '+(finNative?'device':'browser')+'.'].forEach(function(t){ steps.appendChild(el('li',null,t)); });
  box.appendChild(steps);
  const form=finCsvForm();
  box.appendChild(form.el);
  const p1=finInput('password','passphrase (at least '+st.minPassphrase+' characters)');
  const p2=finInput('password','passphrase again');
  box.appendChild(p1); box.appendChild(p2);
  box.appendChild(el('p','fin-note','Nobody can reset the passphrase. Forget it and you start again with your CSV files. Nothing here is synced.'));
  const go=el('button','btn-accent',fin.busy?'Adding…':'Add'); go.disabled=fin.busy;
  go.addEventListener('click',async function(){
    if(p1.value.length<st.minPassphrase){ finSay('Use at least '+st.minPassphrase+' characters for the passphrase.',true); return drawFinCsvSetup(v,st); }
    if(p1.value!==p2.value){ finSay('The two passphrases don’t match.',true); return drawFinCsvSetup(v,st); }
    const file=await form.read(); if(!file){ finSay('Choose a CSV file first.',true); return drawFinCsvSetup(v,st); }
    fin.busy=true; finSay(''); go.disabled=true; go.textContent='Adding…';
    const r=await finApi.financeSetup(p1.value,file).catch(function(e){ return {ok:false,error:e.message}; });
    p1.value=p2.value=''; fin.busy=false;
    if(!r.ok){ finSay(r.error,true); return drawFinCsvSetup(v,st); }
    finSay(finCsvAddedWord(r)); renderFinance();
  });
  box.appendChild(go);
  box.appendChild(finMsgEl());
  v.appendChild(box);
}
// the file, the account it goes in, and its balance (when the file doesn't say)
function finCsvForm(accounts){
  const wrap=el('div','fin-csv-form');
  const pick=el('input','fin-input'); pick.type='file'; pick.accept='.csv,text/csv,text/plain';
  const name=finInput('text','account name, e.g. Chase checking');
  if(accounts&&accounts.length){
    const list=el('datalist'); list.id='finCsvAccounts';
    accounts.forEach(function(a){ const o=el('option'); o.value=a.name; list.appendChild(o); });
    wrap.appendChild(list); name.setAttribute('list','finCsvAccounts');
    name.placeholder='account name (same name adds to it)';
  }
  const bal=finInput('text','balance today (optional)'); bal.inputMode='decimal';
  pick.addEventListener('change',function(){ const f=pick.files[0]; if(f&&!name.value)name.value=f.name.replace(/\.[^.]*$/,'').replace(/[_-]+/g,' ').slice(0,60); });
  [pick,name,bal].forEach(function(i){ wrap.appendChild(i); });
  return { el:wrap, read:async function(){
    const f=pick.files[0]; if(!f)return null;
    if(f.size>10*1024*1024){ finSay('That file is over 10 MB. Download a shorter date range.',true); return null; }
    return { name:f.name, text:await f.text(), account:name.value.trim(), balance:bal.value.trim() };
  } };
}
function finCsvAddedWord(r){
  const span=r.from?' ('+finDate(r.from)+' to '+finDate(r.to)+')':'';
  let s=r.added===r.total?'Added '+r.added+' transactions to '+r.account+span+'.':'Added '+r.added+' new of '+r.total+' transactions to '+r.account+span+'. The rest were already there.';
  if(r.flipped)s+=' Charges were positive numbers in that file, so they were made negative.';
  if(!r.hasBalance)s+=' The file has no balance, so type it under CSV files.';
  return s;
}
// the CSV accounts: another file, the balance, or taking one out
function finCsvFold(d){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono','csv files'));
  fold.open=!!fin.csvOpen;
  fold.addEventListener('toggle',function(){ fin.csvOpen=fold.open; });
  fold.appendChild(el('p','fin-note','Add newer transactions from your bank now and then. Rows already added are skipped.'));
  const form=finCsvForm(d.accounts);
  fold.appendChild(form.el);
  const add=el('button','btn-accent',fin.busy?'Adding…':'Add file'); add.disabled=fin.busy;
  add.addEventListener('click',async function(){
    const file=await form.read(); if(!file){ if(!fin.msg)finSay('Choose a CSV file first.',true); return renderFinance(); }
    fin.busy=true; add.disabled=true; add.textContent='Adding…';
    const r=await finApi.financeImport(file).catch(function(e){ return {ok:false,error:e.message}; });
    fin.busy=false; finSay(r.ok?finCsvAddedWord(r):r.error,!r.ok); renderFinance();
  });
  fold.appendChild(add);
  d.accounts.forEach(function(a){
    const row=el('div','fin-row fin-csv-acct');
    row.appendChild(el('span',null,a.name+' · '+a.transactions.length));
    const bal=finInput('text','balance'); bal.value=String(a.balance); bal.inputMode='decimal';
    bal.addEventListener('change',async function(){ const r=await finApi.financeSetBalance(a.id,bal.value); finSay(r.ok?'':r.error,!r.ok); renderFinance(); });
    const rm=el('button','ghost mono','remove');
    rm.addEventListener('click',async function(){
      if(rm.dataset.sure!=='1'){ rm.dataset.sure='1'; rm.textContent='remove '+a.name+'?'; return; }
      await finApi.financeRemoveAccount(a.id); finSay('Removed '+a.name+'.'); renderFinance();
    });
    row.appendChild(bal); row.appendChild(rm); fold.appendChild(row);
  });
  if(finNative){ const back=el('button','ghost mono','use SimpleFIN instead'); back.addEventListener('click',function(){ finSwitchSource(false); }); fold.appendChild(back); }
  return fold;
}

// the phone: scan or type the code another device's Finance tab shows, then his fingerprint
function drawFinPair(v){
  v.textContent='';
  const box=el('div','fin-card fin-setup');
  box.appendChild(el('h3',null,'Finance on this phone'));
  const steps=el('ol','fin-steps');
  ['On your computer or other phone, open Finance and unlock it.',
   'At the bottom, open “add another device” and choose Show a code.',
   'Tap Scan below or type the code, then use your fingerprint.'].forEach(function(t){ steps.appendChild(el('li',null,t)); });
  box.appendChild(steps);
  box.appendChild(el('p','fin-note','This phone opens Finance only with your fingerprint. It asks for your Finance passphrase once, to match your other devices.'));
  const done=function(r){
    fin.busy=false;
    if(!r.ok){ finSay(r.cancelled?'':r.error,!r.cancelled); return drawFinPair(v); }
    fin.shared=undefined; fin.tokenInstead=false;
    finSay(r.warning||'',!!r.warning); renderFinance(); finShareUp();
  };
  const go=el('button','btn-accent',fin.busy?'Setting up…':'Scan'); go.disabled=fin.busy;
  go.addEventListener('click',async function(){
    fin.busy=true; finSay(''); go.disabled=true; go.textContent='Setting up…';
    if(!finApi.financeScan)return done(await finApi.financePair().catch(function(e){ return {ok:false,error:e.message}; }));
    const s=await finApi.financeScan().catch(function(e){ return {ok:false,error:e.message}; });
    if(!s.ok)return done(s);
    const c=finCodeFromQr(s.text);
    done(await (c?finJoinWithCode(c):finJoinWithText(s.text)).catch(function(e){ return {ok:false,error:e.message}; }));
  });
  box.appendChild(go);
  if(finApi.financeJoin){
    const code=finInput('text','or type the code, like K7QM-4XR9-PB2T'); code.autocapitalize='characters'; code.spellcheck=false;
    const use=el('button','btn-accent','Use code'); use.disabled=fin.busy;
    const typed=async function(){
      const c=pairNormalize(code.value);
      if(!c){ finSay('A code is 12 letters and numbers, like K7QM-4XR9-PB2T.',true); return drawFinPair(v); }
      fin.busy=true; finSay(''); use.disabled=go.disabled=true; use.textContent='Setting up…';
      done(await finJoinWithCode(c).catch(function(e){ return {ok:false,error:e.message}; }));
    };
    use.addEventListener('click',typed);
    code.addEventListener('keydown',function(e){ if(e.key==='Enter')typed(); });
    const row=el('div','fin-row'); row.appendChild(code); row.appendChild(use); box.appendChild(row);
  }
  box.appendChild(finMsgEl());
  if(fin.shared){
    const back=el('button','ghost mono','use the connection from your computer');
    back.addEventListener('click',function(){ fin.tokenInstead=false; finSay(''); renderFinance(); });
    box.appendChild(back);
  }
  box.appendChild(finCsvInstead());
  v.appendChild(box);
}
// the phone: one tap (and once by itself when the tab opens) for the fingerprint prompt
function drawFinPhoneLocked(v){
  v.textContent='';
  const box=el('div','fin-card fin-lock');
  box.appendChild(el('h3',null,'Finance is locked'));
  const go=el('button','btn-accent','Unlock with fingerprint');
  // one prompt at a time, but a request that never came back (or is 15 s old) never blocks the button
  const unlock=async function(){
    if(fin.unlocking&&Date.now()-fin.unlocking<15000)return;
    const mine=fin.unlocking=Date.now(); go.textContent='Unlocking…';
    const r=await finApi.financeUnlock().catch(function(e){ return {ok:false,error:e.message}; });
    if(fin.unlocking===mine)fin.unlocking=0;
    if(r.notVisible){ fin.autoAsked=false; go.textContent='Unlock with fingerprint'; return; } // asked again when the app is back
    finSay(r.ok?(r.warning||''):r.cancelled?'':r.error,!r.ok&&!r.cancelled||!!r.warning);
    if(r.invalidated)fin.invalidated=true;
    renderFinance(); if(r.ok)finShareUp();
  };
  go.addEventListener('click',unlock);
  box.appendChild(go);
  box.appendChild(finMsgEl());
  box.appendChild(finForgetFold(fin.invalidated?'pair again':'remove Finance from this phone','This deletes Finance from this phone only. You can pair again from the computer.'));
  v.appendChild(box);
  // asked by itself once, only while the app is on screen (Android can't show it in the background)
  if(!fin.autoAsked&&!fin.invalidated&&!document.hidden){ fin.autoAsked=true; setTimeout(function(){ if(!document.hidden)unlock(); else fin.autoAsked=false; },250); }
}

/* ── locked ── */
function drawFinLocked(v,st){
  if(finApi.phone)return drawFinPhoneLocked(v);
  v.textContent='';
  const box=el('div','fin-card fin-lock');
  box.appendChild(el('h3',null,'Finance is locked'));
  // Windows Hello first (asked by itself once when the tab opens); the passphrase folded under it
  let passBox=box;
  if(st.hello&&finApi.financeHelloUnlock){
    const hb=el('button','btn-accent','Unlock with Windows Hello');
    const helloUnlock=async function(){
      if(fin.busy)return;
      fin.busy=true; hb.disabled=true; hb.textContent='Waiting for Windows Hello…';
      const r=await finApi.financeHelloUnlock().catch(function(e){ return {ok:false,error:e.message}; });
      fin.busy=false;
      finSay(r.ok?(r.warning||''):r.error,!r.ok&&!!r.error||!!r.warning);
      renderFinance(); if(r.ok)finShareUp();
    };
    hb.addEventListener('click',helloUnlock);
    box.appendChild(hb);
    passBox=el('details','fin-fold fin-pass-fold');
    passBox.appendChild(el('summary','mono','use passphrase'));
    passBox.open=!!(fin.msg&&fin.msgErr); // Hello didn't work: the passphrase is right there
    if(!fin.autoAsked){ fin.autoAsked=true; setTimeout(helloUnlock,200); }
  }
  const pass=finInput('password','passphrase');
  const go=el('button','btn-accent','Unlock');
  const unlock=async function(){
    if(!pass.value||fin.busy)return;
    fin.busy=true; go.disabled=true; go.textContent='Unlocking…';
    const r=await finApi.financeUnlock(pass.value).catch(function(e){ return {ok:false,error:e.message}; });
    pass.value=''; fin.busy=false;
    finSay(r.ok?(r.warning||''):r.error,!r.ok||!!r.warning);
    renderFinance(); if(r.ok)finShareUp();
  };
  pass.addEventListener('keydown',function(e){ if(e.key==='Enter')unlock(); });
  go.addEventListener('click',unlock);
  const row=el('div','fin-row'); row.appendChild(pass); row.appendChild(go); passBox.appendChild(row);
  if(passBox!==box){ box.appendChild(finMsgEl()); box.appendChild(passBox); }
  if(st.waitSeconds&&!fin.msg)finSay('Too many wrong tries. Wait '+st.waitSeconds+' seconds.',true);
  if(passBox===box)box.appendChild(finMsgEl());
  box.appendChild(finForgetFold('forgot your passphrase?',finApi.csv?'It can’t be reset. Forgetting deletes the bank data saved here.'
    :'It can’t be reset. Forgetting deletes the bank data on this computer; you connect again with a new SimpleFIN token.'));
  v.appendChild(box);
  if(passBox===box)pass.focus();
}
/* Forgetting deletes everything, so it stays folded away and needs the word typed before the button works */
function finForgetFold(label,note){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono',label));
  fold.appendChild(el('p','fin-note',note));
  const word=finInput('text','type forget to confirm');
  const go=el('button','fin-forget-go','Forget this connection'); go.disabled=true;
  word.addEventListener('input',function(){ go.disabled=word.value.trim().toLowerCase()!=='forget'; });
  go.addEventListener('click',async function(){
    if(go.disabled)return;
    go.disabled=true;
    if(finShareProfile()&&!finApi.phone)await finShareClear(); // removing it from a phone leaves the computers' copy
    await finApi.financeForget(); fin.invalidated=false; fin.shared=undefined; fin.tokenInstead=false;
    finSay(finApi.csv?'Forgotten. Your bank data is gone from here.':finApi.phone?'Removed from this phone. Pair again from the computer whenever you like.':'Forgotten. Remember to disable it on bridge.simplefin.org too.'); renderFinance();
  });
  const row=el('div','fin-row'); row.appendChild(word); row.appendChild(go); fold.appendChild(row);
  fold.addEventListener('toggle',function(){ if(!fold.open){ word.value=''; go.disabled=true; } });
  return fold;
}
