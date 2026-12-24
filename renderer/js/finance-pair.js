/* Finance tab, another device from a code: showing the 12-character code (and its QR) on a device with Finance
   unlocked, and typing or scanning it on the new one, through the pairing server (pair.js). Also the QR that
   gives a phone its own copy when there is no pairing server.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── another device from a code: any phone or computer with Finance unlocked shows a 12-character code (and on the
   computer a QR of it); the new one types or scans it. The SimpleFIN link and his corrections go sealed under the
   code through the pairing server (renderer/js/pair.js: 10 minutes, once, only the code opens it). ── */
const FIN_PAIR_PREFIX='tasks-finpair:';
function finPairServer(){
  if(typeof pairServer!=='function')return null;
  const p=typeof syncState!=='undefined'&&syncState.cfg&&syncState.cfg.personal;
  return pairServer(p&&p.url,p&&p.key);
}
// a scanned QR → the 12 characters, or null
function finCodeFromQr(text){ const t=String(text||'').trim(); return t.indexOf(FIN_PAIR_PREFIX)===0?pairNormalize(t.slice(FIN_PAIR_PREFIX.length)):null; }
// a code → { ok, text } with the pairing text the other device sealed
async function finTakeCode(code){
  const srv=finPairServer(); if(!srv)return {ok:false,error:'This device has no pairing server. Turn on sync in Settings first.'};
  try{
    const d=await pairDerive(code);
    const r=(await pairRpc(srv,'sync_pair_take',{p_id:d.id}))[0];
    if(r&&r.refused==='rate')return {ok:false,error:'Too many tries from this network. Wait an hour, then try again.'};
    const text=r&&r.sealed?await pairOpen(d.key,r.sealed):null;
    if(!text||text.indexOf('tasks-finance:1:')!==0)return {ok:false,error:'That code didn’t work. Make a new one on your other device.'};
    return {ok:true,text:text};
  }catch(e){ return {ok:false,error:'Couldn’t reach the pairing server: '+e.message}; }
}
// the code on the screen survives the tab drawing itself again
function finShareStop(withdraw){
  const live=fin.shareLive; if(!live)return;
  clearInterval(live.timer); fin.shareLive=null;
  if(withdraw)pairRpc(live.srv,'sync_pair_cancel',{p_id:live.id,p_watch:live.watch}).catch(function(){});
}
function finShareFold(){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono','add another device'));
  const srv=finPairServer();
  if(!srv)return finApi.financePairCode?finPairFold(fold):fold; // no pairing server: the computer's direct QR for a phone
  fold.appendChild(el('p','fin-note','Show a code, then type or scan it in Finance on your other device. Anyone with this code in the next 10 minutes can read your bank accounts, so only use it on your own devices. It works once.'));
  const go=el('button','btn-accent','Show a code');
  const box=el('div','fin-qr');
  const codeEl=el('div','mono fin-code'), info=el('p','fin-note'), qr=el('div');
  const hideBtn=el('button','ghost mono','hide the code');
  box.appendChild(codeEl); box.appendChild(qr); box.appendChild(info); box.appendChild(hideBtn);
  const draw=function(){
    const live=fin.shareLive;
    box.hidden=!live; go.hidden=!!live;
    if(!live)return;
    codeEl.textContent=pairFormat(live.code);
    qr.innerHTML=live.svg||''; // made in the main process by the qrcode package from the code alone
    info.textContent=(live.svg?'Type it or scan it':'Type it')+' on your other device. Works once, for '+Math.max(1,Math.ceil((live.until-Date.now())/60000))+' more min.';
  };
  const tick=async function(){
    const live=fin.shareLive; if(!live)return;
    if(Date.now()>=live.until){ finShareStop(true); finSay('That code ran out. Show a new one when you’re ready.'); return renderFinance(); }
    draw();
    const st=await pairRpc(live.srv,'sync_pair_state',{p_id:live.id,p_watch:live.watch}).catch(function(){ return null; });
    if(fin.shareLive!==live)return;
    if(st==='taken'){ finShareStop(false); finSay('Your other device has Finance now. If that wasn’t you, disable this connection on bridge.simplefin.org.'); renderFinance(); }
    else if(st==='gone'||st==='expired'){ finShareStop(false); renderFinance(); }
  };
  go.addEventListener('click',async function(){
    go.disabled=true;
    try{
      const r=await finApi.financeSharePayload();
      if(!r||!r.ok){ finSay(r&&r.error||'Couldn’t make a code.',true); return renderFinance(); }
      const code=pairNewCode(), d=await pairDerive(code);
      const watch=pairHex(crypto.getRandomValues(new Uint8Array(32)));
      const why=await pairRpc(srv,'sync_pair_put',{p_id:d.id,p_sealed:await pairSeal(d.key,r.text),p_watch:watch});
      if(why){ finSay(why==='rate'?'Too many codes from this network. Try again in an hour.':why==='busy'?'Pairing is busy right now. Try again in a few minutes.':'Couldn’t make a code.',true); return renderFinance(); }
      finShareStop(true);
      const live=fin.shareLive={code:code,id:d.id,watch:watch,srv:srv,until:Date.now()+10*60*1000,svg:'',timer:null};
      live.timer=setInterval(tick,4000);
      if(window.desktop&&window.desktop.syncQr){
        const q=await window.desktop.syncQr(FIN_PAIR_PREFIX+code).catch(function(){ return null; });
        if(q&&q.ok&&fin.shareLive===live)live.svg=q.svg;
      }
      fold.open=true; draw();
    }catch(e){ finSay('Couldn’t make a code: '+e.message,true); renderFinance(); }
    finally{ go.disabled=false; }
  });
  hideBtn.addEventListener('click',function(){ finShareStop(true); draw(); });
  fold.addEventListener('toggle',function(){ if(!fold.open&&fin.shareLive){ finShareStop(true); draw(); } });
  fold.appendChild(go); fold.appendChild(box);
  if(fin.shareLive)fold.open=true;
  draw();
  return fold;
}
/* a phone paired with a code, and no computer has put the link in the :finance row yet: he picks a Finance
   passphrase here and the phone puts the link up under it, so a computer on this sync connects by typing it */
function finPhoneShareFold(){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono','let your computers connect by themselves'));
  fold.appendChild(el('p','fin-note','Pick a Finance passphrase. Your computers on this sync can then connect to SimpleFIN by typing it. Your Finance data is shared only between your devices, locked with it. Nobody can reset it, so keep it somewhere safe.'));
  const p1=finInput('password','passphrase (at least 10 characters)');
  const p2=finInput('password','passphrase again');
  fold.appendChild(p1); fold.appendChild(p2);
  const go=el('button','btn-accent',fin.busy?'Sharing…':'Share with my computers'); go.disabled=fin.busy;
  go.addEventListener('click',async function(){
    if(p1.value.length<10){ finSay('Use at least 10 characters for the passphrase.',true); return renderFinance(); }
    if(p1.value!==p2.value){ finSay('The two passphrases don’t match.',true); return renderFinance(); }
    fin.busy=true; go.disabled=true; go.textContent='Sharing…'; finSay('Locking the connection. This can take up to half a minute.');
    const r=await finApi.financeMakeShareBox(p1.value).catch(function(e){ return {ok:false,error:e.message}; });
    p1.value=p2.value='';
    if(!r.ok){ fin.busy=false; finSay(r.error,true); return renderFinance(); }
    await finShareUp(); fin.busy=false; fin.phoneShareNeed=false;
    finSay('Shared. On a computer on this sync, open Finance and type this passphrase.'); renderFinance();
  });
  fold.appendChild(go);
  return fold;
}
// joining here with a code from the other device: typed, or scanned on the phone
async function finJoinWithCode(code,passphrase){
  const got=await finTakeCode(code);
  if(!got.ok)return got;
  return finJoinWithText(got.text,passphrase);
}
function finJoinWithText(text,passphrase){
  if(finApi.phone)return finApi.financeJoin(text);
  return finNative.financeSetupFromPair(text,passphrase);
}
// the computer's setup screens: a code from his phone or other computer, and a new passphrase for this one
function finCodeJoinFold(v,st,redraw){
  const fold=el('details','fin-fold');
  fold.appendChild(el('summary','mono','have Finance on your phone or another computer? use a code'));
  fold.open=!!fin.codeOpen;
  fold.addEventListener('toggle',function(){ fin.codeOpen=fold.open; });
  fold.appendChild(el('p','fin-note','On that device, unlock Finance and choose add another device → Show a code. Type the code here and pick a passphrase for this computer.'));
  const code=finInput('text','code, like K7QM-4XR9-PB2T'); code.autocapitalize='characters'; code.spellcheck=false;
  const p1=finInput('password','passphrase (at least '+st.minPassphrase+' characters)');
  const p2=finInput('password','passphrase again');
  [code,p1,p2].forEach(function(i){ fold.appendChild(i); });
  const go=el('button','btn-accent',fin.busy?'Connecting…':'Connect with the code'); go.disabled=fin.busy;
  go.addEventListener('click',async function(){
    const c=pairNormalize(code.value);
    if(!c){ finSay('A code is 12 letters and numbers, like K7QM-4XR9-PB2T.',true); return redraw(); }
    if(p1.value.length<st.minPassphrase){ finSay('Use at least '+st.minPassphrase+' characters for the passphrase.',true); return redraw(); }
    if(p1.value!==p2.value){ finSay('The two passphrases don’t match.',true); return redraw(); }
    fin.busy=true; finSay(''); go.disabled=true; go.textContent='Connecting…';
    const r=await finJoinWithCode(c,p1.value).catch(function(e){ return {ok:false,error:e.message}; });
    p1.value=p2.value=''; fin.busy=false;
    if(!r.ok){ finSay(r.error,true); return redraw(); }
    code.value=''; fin.codeOpen=false; fin.shared=undefined; fin.tokenInstead=false;
    finSay(r.warning||'',!!r.warning); renderFinance(); finShareUp();
  });
  fold.appendChild(go);
  return fold;
}

// no pairing server: the phone gets its own copy of Finance from a QR code shown here (mobile/finance-phone.js)
function finPairFold(fold){
  if(!fold){ fold=el('details','fin-fold'); fold.appendChild(el('summary','mono','pair your phone')); }
  fold.appendChild(el('p','fin-note','In Romulus on your phone, open Finance, tap Scan and point it at the code. Anyone who scans this code can read your bank accounts, so only show it to your own phone. It hides after 2 minutes.'));
  const go=el('button','btn-accent','Show the code');
  const box=el('div','fin-qr'); box.hidden=true;
  let timer=null;
  const hide=function(){ clearTimeout(timer); box.innerHTML=''; box.hidden=true; go.hidden=false; };
  go.addEventListener('click',async function(){
    go.disabled=true;
    const r=await finApi.financePairCode().catch(function(e){ return {ok:false,error:e.message}; });
    go.disabled=false;
    if(!r.ok){ finSay(r.error,true); return renderFinance(); }
    box.innerHTML=r.svg; // made in the main process by the qrcode package from the payload
    box.hidden=false; go.hidden=true;
    const done=el('button','ghost mono','hide the code'); done.addEventListener('click',hide); box.appendChild(done);
    timer=setTimeout(hide,120000);
  });
  fold.addEventListener('toggle',function(){ if(!fold.open)hide(); });
  fold.appendChild(go); fold.appendChild(box);
  return fold;
}
