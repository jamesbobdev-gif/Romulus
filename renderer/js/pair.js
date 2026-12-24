/* Pairing codes: Settings → Device sync → "Add a device" shows a code like K7QM-4XR9-PB2T for 10 minutes;
   typing it on the new device fills in and saves the whole sync form there. Nothing to copy between machines.
   The code is 12 characters from Crockford's base32 (60 random bits; no I, L, O or U, so it reads aloud and
   types cleanly). Both devices stretch it with PBKDF2-SHA256 (600,000 rounds) into 64 bytes: the first half
   is the lookup id the server stores the code under, the second the AES-256-GCM key that seals the sync code.
   The code itself never leaves the device, and the server holds only the id and ciphertext, so even its
   operator has to pay the stretching for every guess, within the 10 minutes before the code is gone.
   Server side: supabase/migrations/20261101_sync_pairing.sql (one use, rate limits, a watch token so only
   the device that made the code can see it was taken or withdraw it).
   Where codes meet: the official release's project (window.ROMULUS_PAIR, written by the release build into
   pair-server.js), else this device's own sync project. Loaded after settings.js (syncCodeNow, fillFromSyncCode).

   Six digits (supabase/migrations/20261210_sync_device_passes.sql), where the server has them: "Add a device"
   shows a code like 482 913. Six digits can be guessed, so here they protect nothing by themselves; they only
   say which slot on the server two devices meet in. The new device makes a key pair and leaves the public half
   in the slot; this device asks "allow it?" with a check word made from that key, which the new device shows
   too, then seals the sync code to that public key (devicesSeal in devices.js). Only the new device's private
   key opens it, so neither a guesser nor the server's operator can read it. One request a slot, 30 tries an
   hour a network, 10 minutes. A server without them gets the 12 characters above. */
'use strict';

const PAIR_ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PAIR_LEN=12, PAIR_ROUNDS=600000, PAIR_SALT='romulus-pair-v1', PAIR_TTL_MS=10*60*1000;
function pairNewCode(){
  const b=crypto.getRandomValues(new Uint8Array(PAIR_LEN));
  return Array.from(b,function(x){ return PAIR_ALPHABET[x&31]; }).join(''); // 256 is a multiple of 32: no bias
}
const PAIR_QR_PREFIX='tasks-pair:';
// a scanned QR → the six digits or the 12 characters, or null
function pairFromQr(text){ const t=String(text||'').trim(); if(t.indexOf(PAIR_QR_PREFIX)!==0)return null; const c=t.slice(PAIR_QR_PREFIX.length); return pair6Normalize(c)||pairNormalize(c); }
// six random digits, each equally likely (a draw above the last whole million is thrown away)
function pair6NewCode(){
  const b=new Uint32Array(1);
  do{ crypto.getRandomValues(b); }while(b[0]>=4294000000);
  return String(b[0]%1000000).padStart(6,'0');
}
function pair6Format(code){ return code.slice(0,3)+' '+code.slice(3); }
// what he typed → the six digits, or null. Spaces and dashes are fine.
function pair6Normalize(text){ const s=String(text||'').replace(/[\s-]+/g,''); return /^\d{6}$/.test(s)?s:null; }
// the slot two devices meet in
async function pair6Id(code){ return pairHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('romulus-pair6:'+code)))); }
// four characters both devices show for one public key, so he can see the request is from the device in his hand
async function pairCheckWord(pub){
  const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(pub&&pub.x)+'|'+String(pub&&pub.y))));
  return Array.from(b.slice(0,4),function(x){ return PAIR_ALPHABET[x&31]; }).join('');
}
// the sync code with a pass for the device that will use it (devices.js), and reading it back out ('' = none)
function pairCodeWithPass(text,prefix,pass){
  try{ const o=JSON.parse(atob(String(text).slice(prefix.length))); if(!pass)return text; o.p=pass; return prefix+btoa(JSON.stringify(o)); }catch(e){ return text; }
}
function pairCodePass(text,prefix){
  try{ const p=JSON.parse(atob(String(text).slice(prefix.length))).p; return typeof p==='string'&&/^[0-9a-f]{16}\.[A-Za-z0-9_-]{32,64}$/.test(p)?p:''; }catch(e){ return ''; }
}
/* The sync code for the settings this device syncs with right now (cfg: syncState.cfg), or null when it syncs
   nothing. A pairing code hands this over, never what is typed in the Settings boxes: a key sitting there unsaved
   (Generate key pressed, or one left from before a key change) paired the new device onto a key no other device
   was on, so it said "paired" and then never synced. Fields as SYNC_CODE_FIELDS in settings.js. */
function pairCodeFromCfg(cfg,prefix){
  const p=cfg&&cfg.personal;
  if(!p||!p.url||!p.key||!p.syncKey)return null;
  const o={u:p.url,k:p.key,s:p.syncKey};
  [['w','work'],['a','agent'],['c','school']].forEach(function(x){ const l=cfg[x[1]]; if(l&&l.syncKey&&!l.derived)o[x[0]]=l.syncKey; });
  if(cfg.family&&cfg.family.syncKey)o.f=cfg.family.syncKey;
  return prefix+btoa(JSON.stringify(o));
}
function pairFormat(code){ return code.match(/.{1,4}/g).join('-'); }
// what he typed → the 12 characters, or null. Lowercase, spaces and dashes are fine; O reads as 0, I and L as 1.
function pairNormalize(text){
  const s=String(text||'').toUpperCase().replace(/[\s-]+/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');
  if(s.length!==PAIR_LEN)return null;
  for(const ch of s)if(PAIR_ALPHABET.indexOf(ch)<0)return null;
  return s;
}
function pairHex(bytes){ return Array.from(bytes,function(b){ return b.toString(16).padStart(2,'0'); }).join(''); }
async function pairDerive(code){
  const enc=new TextEncoder();
  const base=await crypto.subtle.importKey('raw',enc.encode(code),'PBKDF2',false,['deriveBits']);
  const bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(PAIR_SALT),iterations:PAIR_ROUNDS},base,512));
  const key=await crypto.subtle.importKey('raw',bits.slice(32),{name:'AES-GCM'},false,['encrypt','decrypt']);
  return {id:pairHex(bits.slice(0,32)),key:key};
}
function pairB64(bytes){ let s=''; bytes.forEach(function(b){ s+=String.fromCharCode(b); }); return btoa(s); }
async function pairSeal(key,text){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:iv},key,new TextEncoder().encode(text)));
  const out=new Uint8Array(iv.length+ct.length); out.set(iv); out.set(ct,iv.length);
  return pairB64(out);
}
// null when it doesn't open (a wrong key or a changed byte)
async function pairOpen(key,sealed){
  try{
    const b=Uint8Array.from(atob(sealed),function(c){ return c.charCodeAt(0); });
    return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},key,b.slice(12)));
  }catch(e){ return null; }
}
// {url, key} of the project codes meet in, or null
function pairServer(ownUrl,ownKey){
  const p=typeof window!=='undefined'&&window.ROMULUS_PAIR;
  if(p&&p.url&&p.key)return {url:p.url,key:p.key};
  return ownUrl&&ownKey?{url:ownUrl,key:ownKey}:null;
}
// the host of the project a sync code points at ('' when it holds none). The code keeps the address under "u"
// (SYNC_CODE_FIELDS in settings.js); reading "url" here made every typed or scanned pairing code fail.
function pairCodeHost(text,prefix){
  try{ return new URL(JSON.parse(atob(String(text).slice(prefix.length))).u).host; }catch(e){ return ''; }
}
// say whose project this is before adopting a whole sync code, typed or scanned: a code someone else talked him
// into using would otherwise move his lists into their project without a word. → true when he said yes
function pairAdoptOk(text){
  const host=pairCodeHost(text,SYNC_CODE_PREFIX);
  if(!host){ setSyncStatus('that code didn’t hold a sync project address',true); return false; }
  if(!confirm('Use the sync project at '+host+'?\n\nYour lists will be kept there from now on. Only continue if this is your own project (or one you were given on purpose).')){ setSyncStatus('not paired'); return false; }
  return true;
}
async function pairRpc(server,fn,body){
  const res=await fetch(server.url.replace(/\/+$/,'')+'/rest/v1/rpc/'+fn,{method:'POST',
    headers:{'apikey':server.key,'Authorization':'Bearer '+server.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!res.ok)throw new Error(res.status===404?'this sync project has no pairing codes yet':'HTTP '+res.status);
  return res.json();
}

if(typeof document!=='undefined'&&document.getElementById('pairAddBtn')){
  const addBtn=$('pairAddBtn'), box=$('pairBox'), codeEl=$('pairCode'), infoEl=$('pairInfo'), qrEl=$('pairQr');
  let live=null; // {server, id, watch, timer, until, six (a 6-digit code), sc (the sync code to hand over)}
  const server=function(){ return pairServer($('syncUrl').value.trim(),$('syncAnonKey').value.trim()); };
  const stop=function(withdraw){
    if(!live)return;
    clearInterval(live.timer);
    if(withdraw)pairRpc(live.server,live.six?'sync_pair6_cancel':'sync_pair_cancel',{p_id:live.id,p_watch:live.watch}).catch(function(){});
    live=null; box.hidden=true; codeEl.textContent=''; qrEl.innerHTML=''; qrEl.hidden=true; addBtn.textContent='Add a device';
  };
  const tick=async function(){
    if(!live)return;
    const left=live.until-Date.now();
    if(left<=0){ stop(true); setSyncStatus('that code ran out: press Add a device for a new one',true); return; }
    infoEl.textContent=(qrEl.hidden?'Type it on the other device.':'Scan it with the phone, or type it.')+' '+Math.ceil(left/60000)+' min left.';
    if(live.six){ await tick6(); return; }
    const st=await pairRpc(live.server,'sync_pair_state',{p_id:live.id,p_watch:live.watch}).catch(function(){ return null; });
    if(!live)return;
    if(st==='taken'){ stop(false); setSyncStatus('paired: the other device has your sync settings now. If that wasn’t you, generate a new sync key.'); }
    else if(st==='gone'||st==='expired'){ stop(false); setSyncStatus('that code is gone: press Add a device for a new one',true); }
  };
  /* A 6-digit code: when a device has typed it, ask here before anything is handed over. The settings go out
     sealed to that device's public key, with a pass made for it. */
  const tick6=async function(){
    const mine=live; if(mine.asking)return;
    const r=await pairRpc(mine.server,'sync_pair6_state',{p_id:mine.id,p_watch:mine.watch}).catch(function(){ return null; });
    if(live!==mine||!r)return;
    if(r.state==='taken'||r.state==='given'){ if(r.state==='taken'){ stop(false); setSyncStatus('paired: the other device has your sync settings now.'); } return; }
    if(r.state==='gone'||r.state==='expired'){ stop(false); setSyncStatus('that code is gone: press Add a device for a new one',true); return; }
    if(r.state!=='asked')return;
    mine.asking=true;
    try{
      let pub=null; try{ pub=JSON.parse(r.pub); }catch(e){}
      if(!pub||pub.kty!=='EC'||pub.crv!=='P-256'||typeof pub.x!=='string'||typeof pub.y!=='string'){ stop(true); setSyncStatus('that request couldn’t be read: press Add a device for a new code',true); return; }
      pub={kty:'EC',crv:'P-256',x:pub.x,y:pub.y};
      const word=await pairCheckWord(pub);
      if(!confirm('A device typed your code and is asking for your lists.\n\nIt should be showing the check word '+word+'.\n\nAllow it only if the device in your hand shows that same word.')){ stop(true); setSyncStatus('not paired: the code was withdrawn'); return; }
      if(live!==mine)return;
      const p=syncState.cfg&&syncState.cfg.personal;
      const pass=p&&typeof syncPassMint==='function'?await syncPassMint():''; // the code is this device's saved settings (syncCodeNow), so the pass fits it
      if(!pass&&window.passState&&window.passState.live){ stop(true); setSyncStatus('couldn’t make a pass for the new device: check this one is online, then press Add a device again',true); return; }
      const sealed=JSON.stringify(await devicesSeal(pub,pairCodeWithPass(mine.sc,SYNC_CODE_PREFIX,pass)));
      const ok=await pairRpc(mine.server,'sync_pair6_give',{p_id:mine.id,p_watch:mine.watch,p_sealed:sealed});
      if(ok!==true){ stop(true); setSyncStatus('the code ran out before the settings were sent: press Add a device for a new one',true); return; }
      stop(false); setSyncStatus('paired: the other device has your sync settings now.');
    }catch(e){ stop(true); setSyncStatus('couldn’t pair: '+e.message,true); }
    finally{ mine.asking=false; }
  };
  // → true when a 6-digit code is up, false when this server has none (the 12 characters are used), or a message shown
  const add6=async function(srv,sc){
    for(let i=0;i<4;i++){
      const code=pair6NewCode(), id=await pair6Id(code), watch=pairHex(crypto.getRandomValues(new Uint8Array(32)));
      let why;
      try{ why=await pairRpc(srv,'sync_pair6_open',{p_id:id,p_watch:watch}); }
      catch(e){ if(/no pairing codes yet/.test(e.message))return false; throw e; }
      if(why==='taken')continue; // another pairing somewhere drew the same digits: draw again
      if(why){ setSyncStatus(why==='rate'?'too many codes from this network: try again in an hour':why==='busy'?'pairing is busy right now: try again in a few minutes':'couldn’t make a code',true); return true; }
      live={six:true,sc:sc,server:srv,id:id,watch:watch,until:Date.now()+PAIR_TTL_MS,timer:setInterval(tick,3000)};
      codeEl.textContent=pair6Format(code); box.hidden=false; addBtn.textContent='Hide the code';
      if(window.desktop&&window.desktop.syncQr){
        const q=await window.desktop.syncQr(PAIR_QR_PREFIX+code).catch(function(){ return null; });
        if(q&&q.ok&&live&&live.id===id){ qrEl.innerHTML=q.svg; qrEl.hidden=false; }
      }
      setSyncStatus('type this code on your other device, then press Allow here when it asks');
      tick();
      return true;
    }
    setSyncStatus('couldn’t make a code: try again',true); return true;
  };
  addBtn.addEventListener('click',async function(){
    if(live){ stop(true); return; }
    const sc=syncCodeNow(); if(!sc){ if(typeof syncShowFirstSteps==='function')syncShowFirstSteps(); setSyncStatus('nothing syncs here yet: set this device up first with the steps below',true); return; }
    const srv=server(); if(!srv){ setSyncStatus('fill in the project URL and key first',true); return; }
    addBtn.disabled=true; setSyncStatus('making a code…');
    try{
      if(await add6(srv,sc))return;
      const code=pairNewCode(), d=await pairDerive(code);
      const watch=pairHex(crypto.getRandomValues(new Uint8Array(32)));
      const why=await pairRpc(srv,'sync_pair_put',{p_id:d.id,p_sealed:await pairSeal(d.key,sc),p_watch:watch});
      if(why){ setSyncStatus(why==='rate'?'too many codes from this network: try again in an hour':why==='busy'?'pairing is busy right now: try again in a few minutes':'couldn’t make a code',true); return; }
      live={server:srv,id:d.id,watch:watch,until:Date.now()+PAIR_TTL_MS,timer:setInterval(tick,4000)};
      codeEl.textContent=pairFormat(code); box.hidden=false; addBtn.textContent='Hide the code';
      // the same code as a QR for the phone's Scan code (drawn by main/device-sync.js sync:qr, desktop only)
      if(window.desktop&&window.desktop.syncQr){
        const q=await window.desktop.syncQr(PAIR_QR_PREFIX+code).catch(function(){ return null; });
        if(q&&q.ok&&live&&live.id===d.id){ qrEl.innerHTML=q.svg; qrEl.hidden=false; }
      }
      setSyncStatus('anyone who types this code in the next 10 minutes gets your lists: only type it on your own device');
      tick();
    }catch(e){ setSyncStatus('couldn’t make a code: '+e.message,true); }
    finally{ addBtn.disabled=false; }
  });
  $('syncSection').addEventListener('toggle',function(){ if(!this.open)stop(true); });
  const useBtn=$('pairUseBtn'), input=$('pairCodeIn');
  /* Six digits typed here: leave a public key in the slot, show the check word, and wait for the other device
     to say yes. → the sync code, or null with the reason shown. */
  const take6=async function(srv,code){
    const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
    const j=await crypto.subtle.exportKey('jwk',pair.publicKey), pub={kty:j.kty,crv:j.crv,x:j.x,y:j.y};
    const id=await pair6Id(code), claim=pairHex(crypto.getRandomValues(new Uint8Array(32)));
    const r=await pairRpc(srv,'sync_pair6_join',{p_id:id,p_pub:JSON.stringify(pub),p_claim:claim});
    if(r==='rate'){ setSyncStatus('too many tries from this network: wait an hour, then try again',true); return null; }
    if(r!=='ok'){ setSyncStatus('that code didn’t work: it may be mistyped, used or run out. Press Add a device on the other device for a new one.',true); return null; }
    const word=await pairCheckWord(pub), until=Date.now()+PAIR_TTL_MS;
    while(Date.now()<until){
      setSyncStatus('Check word: '+word+'. The other device is asking now: press OK there if it shows the same word.');
      await new Promise(function(done){ setTimeout(done,2000); });
      const f=await pairRpc(srv,'sync_pair6_fetch',{p_id:id,p_claim:claim}).catch(function(){ return null; });
      if(!f||f.state==='waiting')continue;
      if(f.state!=='ready')break;
      try{ return await devicesOpen(pair.privateKey,JSON.parse(f.sealed)); }catch(e){ break; }
    }
    setSyncStatus('not paired: the other device didn’t allow it, or the code ran out',true); return null;
  };
  const use=async function(){
    const six=pair6Normalize(input.value), code=six?null:pairNormalize(input.value);
    if(!six&&!code){ setSyncStatus('a pairing code is 6 numbers, like 482 913',true); return; }
    const srv=server(); if(!srv){ setSyncStatus('this build has no pairing server: use Copy sync code on the other device instead',true); return; }
    useBtn.disabled=true; setSyncStatus('pairing…');
    try{
      let text;
      if(six){ text=await take6(srv,six); if(!text)return; }
      else{
        const d=await pairDerive(code);
        const r=(await pairRpc(srv,'sync_pair_take',{p_id:d.id}))[0];
        if(r&&r.refused==='rate'){ setSyncStatus('too many tries from this network: wait an hour, then try again',true); return; }
        text=r&&r.sealed?await pairOpen(d.key,r.sealed):null;
      }
      if(!text||text.indexOf(SYNC_CODE_PREFIX)!==0){ setSyncStatus('that code didn’t work: it may be mistyped, used or run out. Make a new one on the other device.',true); return; }
      input.value='';
      if(pairAdoptOk(text)&&fillFromSyncCode(text)){ setSyncStatus('paired: saving…'); $('syncSaveBtn').click(); }
    }catch(e){ setSyncStatus('couldn’t pair: '+e.message,true); }
    finally{ useBtn.disabled=false; }
  };
  useBtn.addEventListener('click',use);
  input.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); use(); } });
  // the phone scans the computer's QR with the scanner Finance pairing uses (FinanceVault.scan): a pairing
  // code pairs at once; the older whole-sync-code QR (Show code for phone) still works too
  const cap=window.Capacitor;
  if(cap&&typeof cap.nativePromise==='function'&&cap.isPluginAvailable&&cap.isPluginAvailable('FinanceVault')){
    const scanBtn=$('pairScanBtn'); scanBtn.hidden=false;
    scanBtn.addEventListener('click',async function(){
      let text='';
      try{ text=String((await cap.nativePromise('FinanceVault','scan',{})).text||'').trim(); }
      catch(e){ if(!/cancel/i.test(String(e&&(e.code||e.message))))setSyncStatus('the scanner didn’t start',true); return; }
      const code=pairFromQr(text);
      if(code){ input.value=code.length===6?pair6Format(code):pairFormat(code); use(); return; }
      if(text.indexOf(SYNC_CODE_PREFIX)===0){ if(pairAdoptOk(text)&&fillFromSyncCode(text)){ setSyncStatus('paired: saving…'); $('syncSaveBtn').click(); } return; }
      setSyncStatus('that isn’t a pairing code: press Add a device on the computer and scan the code it shows',true);
    });
  }
}

if(typeof module!=='undefined')module.exports={pairCodeFromCfg,pair6NewCode,pair6Format,pair6Normalize,pair6Id,pairCheckWord,pairCodeWithPass,pairCodePass,pairCodeHost,pairNewCode,pairFormat,pairFromQr,PAIR_QR_PREFIX,pairNormalize,pairDerive,pairSeal,pairOpen,pairServer,PAIR_ALPHABET,PAIR_LEN};
