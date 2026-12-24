/* Settings → Device sync → Devices: every device that syncs these lists, and taking one off.
   Every device holds the same sync key (the password to the lists), so the server can't tell devices apart
   and can't shut just one out. What this does instead:
   - Each device keeps an entry in the ':devices' row next to the personal list (encrypted like the list when
     the lists are v2): its name, kind, version, when it was last seen, and the public half of an ECDH P-256
     key pair it made for itself. The private half stays on the device, in IndexedDB, and can't be exported.
   - Removing a device (or Rotate sync key, which removes none) moves every list to a new sync key
     (syncRotateKey in settings.js), then leaves a hand-off in the OLD ':devices' row: the new settings sealed
     to each kept device's public key (ephemeral ECDH → HKDF → AES-GCM). A kept device reads its hand-off on
     its next sync and moves over by itself. The removed one finds no hand-off for itself, so it stops
     syncing: the new key never reached it. A device from before this (no key pair) has to be paired again.
   Device passes (supabase/migrations/20261210_sync_device_passes.sql) make that simpler where the server has them:
   - Each device also holds a pass of its own, a random secret the server keeps only the SHA-256 of. It is sent
     with every request (syncHeaders in sync.js) and its id (not the secret) is in the device's entry here.
   - Remove tells the server to keep the passes of the devices that stay and cancel the rest. The removed
     device is refused from then on; the sync key stays, and no other device has to do anything.
   - A device gives itself a pass while the account doesn't ask for them yet (before its first Remove). After
     that only a device with a pass can make one, which it does for a device it is pairing (pair.js).
   Where the server has no passes (an own project without that migration), Remove changes the key as before.
   The pure parts (doc merge, labels, sealing) are module-loadable for test/devices.test.js. */
'use strict';

const DEVICES_SFX=':devices';
const DEVICES_BEAT_MS=60*60*1000; // seen at most once an hour: every write wakes the other devices
const DEVICES_SALT='romulus-device-handoff-v1';

// this device's entry in the doc ({name, kind, os, version, pub}) → the doc to write, other entries kept
function devicesWithMe(doc,id,me,now){
  const d=doc&&typeof doc==='object'?doc:{};
  const devices=Object.assign({},d.devices||{});
  const old=devices[id]||{};
  devices[id]=Object.assign({},old,me,{added:old.added||now,seen:now});
  const out=Object.assign({},d,{v:1,devices:devices});
  return out;
}
// does the doc need this device's heartbeat: missing, changed, or not seen for an hour
function devicesNeedBeat(doc,id,me,now){
  const e=doc&&doc.devices&&doc.devices[id];
  if(!e)return true;
  if(['name','kind','os','version','pass'].some(function(k){ return (e[k]||null)!==(me[k]||null); }))return true;
  if(JSON.stringify(e.pub||null)!==JSON.stringify(me.pub||null))return true;
  // its usage readings, for the devices that have none of their own (usage-share.js)
  if(me.usage&&typeof usageShareChanged==='function'&&usageShareChanged(e.usage,me.usage,now))return true;
  return !(now-(e.seen||0)<DEVICES_BEAT_MS);
}
// the doc's devices, this one first, then the most recently seen
function devicesList(doc,myId){
  const d=(doc&&doc.devices)||{};
  return Object.keys(d).map(function(id){ return Object.assign({id:id,me:id===myId},d[id]); })
    .sort(function(a,b){ return (b.me-a.me)||((b.seen||0)-(a.seen||0)); });
}
function devicesSeenLabel(seen,now){
  if(!seen)return 'never seen';
  const m=Math.round((now-seen)/60000);
  if(m<DEVICES_BEAT_MS/60000+5)return 'active in the last hour';
  const h=Math.round(m/60);
  if(h<24)return 'seen '+h+' hours ago';
  const days=Math.round(h/24);
  return days===1?'seen yesterday':'seen '+days+' days ago';
}
function devicesKindLabel(e){
  const os=e.os||'';
  return e.kind==='phone'?(os?os+' phone':'Phone'):e.kind==='computer'?(os?os+' computer':'Computer'):'Browser';
}
// 1.2.2 is newer than 1.1.1; a 'v' in front is ignored (the same rule as update-sync.js, which the tests don't load)
function devicesVersionNewer(a,b){
  const x=String(a||'').replace(/^v/i,'').split('.').map(Number), y=String(b||'').replace(/^v/i,'').split('.').map(Number);
  for(let i=0;i<Math.max(x.length,y.length);i++){
    const p=x[i]||0, q=y[i]||0;
    if(isNaN(p)||isNaN(q))return false;
    if(p!==q)return p>q;
  }
  return false;
}
// the newest version any of these devices runs, or null
function devicesNewest(items){
  return items.reduce(function(best,e){ return e.version&&(!best||devicesVersionNewer(e.version,best))?e.version:best; },null);
}
// "v1.2.2", or "v1.1.1 · behind" when another device runs a newer one; nothing when the device never said
function devicesVersionLabel(e,newest){
  if(!e.version)return null;
  return 'v'+e.version+(newest&&devicesVersionNewer(newest,e.version)?' · behind':'');
}

/* sealing the new settings to one device's public key */
function devB64(bytes){ let s=''; new Uint8Array(bytes).forEach(function(b){ s+=String.fromCharCode(b); }); return btoa(s); }
function devUnB64(s){ return Uint8Array.from(atob(String(s)),function(c){ return c.charCodeAt(0); }); }
async function devAesFrom(subtle,priv,pub){
  const bits=await subtle.deriveBits({name:'ECDH',public:pub},priv,256);
  const hk=await subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  return subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode(DEVICES_SALT),info:new Uint8Array(0)},hk,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function devicesSeal(pubJwk,text){
  const subtle=crypto.subtle;
  const pub=await subtle.importKey('jwk',pubJwk,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const eph=await subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const key=await devAesFrom(subtle,eph.privateKey,pub);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await subtle.encrypt({name:'AES-GCM',iv:iv},key,new TextEncoder().encode(text));
  const epk=await subtle.exportKey('jwk',eph.publicKey);
  return {epk:{kty:epk.kty,crv:epk.crv,x:epk.x,y:epk.y},iv:devB64(iv),ct:devB64(ct)};
}
async function devicesOpen(privKey,sealed){
  const subtle=crypto.subtle;
  const epk=await subtle.importKey('jwk',sealed.epk,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const key=await devAesFrom(subtle,privKey,epk);
  const pt=await subtle.decrypt({name:'AES-GCM',iv:devUnB64(sealed.iv)},key,devUnB64(sealed.ct));
  return new TextDecoder().decode(pt);
}
// the hand-off for every kept device that has a key pair: {handoff:{id: sealed}, left:[names without one]}
async function devicesHandoff(doc,keepIds,text){
  const d=(doc&&doc.devices)||{}, handoff={}, left=[];
  for(const id of keepIds){
    const e=d[id]; if(!e)continue;
    if(e.pub)handoff[id]=await devicesSeal(e.pub,text); else left.push(e.name||'a device');
  }
  return {handoff:handoff,left:left};
}
/* A pass: 'id.secret'. The id is 16 hex characters and not secret (the device list names it); the secret is 32
   random bytes, of which the server only ever stores the SHA-256. */
const PASS_SHAPE=/^([0-9a-f]{16})\.([A-Za-z0-9_-]{32,64})$/;
function passIdOf(text){ const m=PASS_SHAPE.exec(String(text||'')); return m?m[1]:''; }
async function passNew(){
  const hex=function(b){ return Array.from(b,function(x){ return x.toString(16).padStart(2,'0'); }).join(''); };
  const id=hex(crypto.getRandomValues(new Uint8Array(8)));
  const secret=devB64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const hash=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))));
  return {id:id,text:id+'.'+secret,hash:hash};
}
// Remove: the pass ids that stay. Every listed device that isn't being removed, and always this device's own.
function devicesKeepPasses(devices,goneIds,mine){
  const out=[];
  const add=function(x){ if(/^[0-9a-f]{16}$/.test(String(x||''))&&out.indexOf(x)<0)out.push(x); };
  add(mine);
  Object.keys(devices||{}).forEach(function(id){ if(goneIds.indexOf(id)<0)add(devices[id]&&devices[id].pass); });
  return out;
}
// the devices a key change leaves out: one id, a list of ids, or none → a list with each id once
function devicesRemoveIds(remove){
  return (Array.isArray(remove)?remove:[remove]).filter(function(x,i,a){ return typeof x==='string'&&x&&a.indexOf(x)===i; });
}
// "Phone", "Phone and Laptop", "Phone, Laptop and Tablet"
function devicesNames(names){
  const n=names.map(function(x){ return x||'a device'; });
  return n.length<2?(n[0]||''):n.slice(0,-1).join(', ')+' and '+n[n.length-1];
}
// Removing a device takes typing the word, so a stray click (or a click and Enter) can't do it
const DEVICES_REMOVE_WORD='REMOVE';
function devicesTypedRemove(text){ return String(text||'').trim().toUpperCase()===DEVICES_REMOVE_WORD; }
/* May this hand-off be followed? raw: the sync settings it carries; cur: the ones this device has now. Every list in
   it has to be on a server this device already syncs with, with that server's own access key. */
function devicesHandoffStays(raw,cur){
  const lists=function(c){ if(!c||typeof c!=='object')return []; if(c.url)c={personal:c}; return Object.keys(c).map(function(k){ return c[k]; }).filter(function(p){ return p&&typeof p==='object'; }); };
  const at=function(p){ return String(p.url||'').trim().replace(/\/+$/,'').toLowerCase()+' '+String(p.key||''); };
  const mine={}; lists(cur).forEach(function(p){ if(p.url)mine[at(p)]=1; });
  const theirs=lists(raw);
  return theirs.length>0&&theirs.every(function(p){ return p.url&&mine[at(p)]===1; });
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={PASS_SHAPE,passIdOf,passNew,devicesKeepPasses,devicesRemoveIds,devicesTypedRemove,devicesNames,devicesHandoffStays,devicesWithMe,devicesNeedBeat,devicesList,devicesSeenLabel,devicesKindLabel,devicesNewest,devicesVersionLabel,devicesSeal,devicesOpen,devicesHandoff,DEVICES_BEAT_MS};
} else {
  /* ── this device ── */
  const DEV_ID_KEY='tasks.deviceId', DEV_NAME_KEY='tasks.deviceName';
  const devState={doc:null,unsupported:false,info:null,keys:null,drawn:false};
  window.devState=devState;
  function deviceId(){
    let id=null; try{ id=localStorage.getItem(DEV_ID_KEY); }catch(e){}
    if(!id){ id='d_'+(crypto.randomUUID?crypto.randomUUID():devB64(crypto.getRandomValues(new Uint8Array(16)))).replace(/[^A-Za-z0-9_-]/g,''); try{ localStorage.setItem(DEV_ID_KEY,id); }catch(e){} }
    return id;
  }
  // the key pair: kept in IndexedDB as CryptoKeys, the private one not exportable. null where there's no IndexedDB
  function devIdb(){
    return new Promise(function(res,rej){
      const r=indexedDB.open('romulus-device',1);
      r.onupgradeneeded=function(){ r.result.createObjectStore('keys'); };
      r.onsuccess=function(){ res(r.result); }; r.onerror=function(){ rej(r.error); };
    });
  }
  function devIdbDo(mode,fn){
    return devIdb().then(function(db){ return new Promise(function(res,rej){
      const tx=db.transaction('keys',mode), q=fn(tx.objectStore('keys'));
      tx.oncomplete=function(){ db.close(); res(q&&q.result); }; tx.onerror=function(){ db.close(); rej(tx.error); };
    }); });
  }
  async function deviceKeys(){
    if(devState.keys)return devState.keys;
    try{
      let k=await devIdbDo('readonly',function(s){ return s.get('ecdh'); });
      if(!k||!k.priv||!k.pub){
        const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
        const j=await crypto.subtle.exportKey('jwk',pair.publicKey);
        k={priv:pair.privateKey,pub:{kty:j.kty,crv:j.crv,x:j.x,y:j.y}};
        await devIdbDo('readwrite',function(s){ return s.put(k,'ecdh'); });
      }
      devState.keys=k;
    }catch(e){ devState.keys={priv:null,pub:null}; }
    return devState.keys;
  }
  async function deviceMe(){
    if(!devState.info){
      let info={};
      if(window.desktop&&window.desktop.syncDeviceInfo){ try{ info=await window.desktop.syncDeviceInfo(); }catch(e){} }
      const cap=window.Capacitor, phone=!!(cap&&cap.isNativePlatform&&cap.isNativePlatform());
      const ios=phone&&typeof cap.getPlatform==='function'&&cap.getPlatform()==='ios';
      // the phone's version is baked into its page by mobile/prepare-www.js; a computer's comes from the main process
      devState.info={name:info.name||(phone?(ios?'iPhone':'Phone'):'Browser'),kind:info.os?'computer':phone?'phone':'browser',os:info.os||(phone?(ios?'iOS':'Android'):''),version:info.version||(phone&&window.ROMULUS_VERSION)||null};
    }
    let name=null; try{ name=localStorage.getItem(DEV_NAME_KEY); }catch(e){}
    const k=await deviceKeys();
    const me={name:(name||devState.info.name).slice(0,60),kind:devState.info.kind,os:devState.info.os,version:devState.info.version,pub:k.pub};
    const pid=passIdOf(syncState.cfg&&syncState.cfg.personal&&syncState.cfg.personal.pass); if(pid)me.pass=pid; // which pass is this device's (the id, never the secret)
    if(window.usageShared)me.usage=window.usageShared; // what this computer's Usage card reads (wiring-ai.js)
    return me;
  }
  window.deviceId=deviceId;
  window.deviceMe=deviceMe;
  window.deviceKeys=deviceKeys; // the family list hands its new key to this device's key pair too (family-list.js)
  window.devicesProfileOf=function(p){ return validProfile(p)?Object.assign({},p,{syncKey:p.syncKey+DEVICES_SFX}):null; };
  function devicesProfile(){ return devicesProfileOf(syncState.cfg&&syncState.cfg.personal); }

  /* ── this device's pass ──
     passState.live: the server knows this device's pass, so Remove can cancel a pass and leave the key alone. */
  const passState={checked:'',triedAt:0,live:false,unsupported:{}};
  window.passState=passState;
  const PASS_OFF='off';
  /* Once per key and start (and again a minute later while there is no answer): is this device's pass known to the
     server? No pass yet and none asked for → it makes one and saves it with the sync settings.
     → 'off' when passes are asked for and this device has none (it was removed), else null. */
  window.syncPassTick=async function(){
    const c=syncState.cfg, p=c&&c.personal;
    if(!validProfile(p)||passState.unsupported[p.url])return null;
    const k=p.url+'|'+p.syncKey+'|'+(p.pass||''), now=Date.now();
    if(passState.checked===k)return null;
    if(passState.triedAt&&now-passState.triedAt<60000)return null;
    passState.triedAt=now; passState.live=false;
    let st, rk;
    try{ rk=await syncRowKey(p); st=await syncRpc(p,'sync_pass_state',{p_sync_key:rk}); }
    catch(e){ if(e&&e.removed)return PASS_OFF; if(/HTTP 404/.test(String(e&&e.message)))passState.unsupported[p.url]=true; return null; } // a server from before passes
    if(st==='ok'){ passState.checked=k; passState.live=true; passState.triedAt=0; return null; }
    if(st==='off')return PASS_OFF;
    if(st!=='open')return null; // 'none': the account starts with this device's first upload; asked again in a minute
    const n=await passNew();
    let r; try{ r=await syncRpc(p,'sync_pass_add',{p_sync_key:rk,p_id:n.id,p_hash:n.hash}); }catch(e){ return null; }
    if(r==='off')return PASS_OFF;
    if(r!=='ok'||syncState.cfg!==c)return null; // the settings changed while this ran: the next sync asks again
    syncState.cfg=normalizeSyncCfg(Object.assign({},c,{personal:Object.assign({},p,{pass:n.text})}));
    await syncCfgPersist(syncState.cfg);
    passState.checked=p.url+'|'+p.syncKey+'|'+n.text; passState.live=true; passState.triedAt=0;
    return null;
  };
  // a pass for a device being paired from here (pair.js, the sync code): '' where the server has none to give
  window.syncPassMint=async function(){
    const p=syncState.cfg&&syncState.cfg.personal;
    if(!validProfile(p)||passState.unsupported[p.url])return '';
    try{
      const n=await passNew();
      return (await syncRpc(p,'sync_pass_add',{p_sync_key:await syncRowKey(p),p_id:n.id,p_hash:n.hash}))==='ok'?n.text:'';
    }catch(e){ if(/HTTP 404/.test(String(e&&e.message)))passState.unsupported[p.url]=true; return ''; }
  };
  // sync stops here and the settings are forgotten; the tasks stay
  window.devicesTakenOff=devicesTakenOff;
  async function devicesTakenOff(msg){
    clearInterval(syncState.pollTimer); clearTimeout(syncState.pushTimer); liveStop();
    syncState.docs={}; syncState.cfg=null; await syncCfgPersist(null);
    devState.doc=null; passState.checked=''; passState.live=false;
    if(typeof syncFillForm==='function')syncFillForm();
    setSyncStatus(msg||SYNC_REMOVED,true);
    if(typeof render==='function')render();
    return 'off';
  }

  /* Called at the start of each sync (sync.js syncOnce). → 'moved' (this device switched to a new sync key: sync
     again), 'off' (it was removed: sync is off now), or null. Never throws: the lists sync either way. */
  window.devicesTick=async function(){
    try{ if(await window.syncPassTick()===PASS_OFF)return await devicesTakenOff(); }catch(e){}
    const p=devicesProfile(); if(!p||devState.unsupported)return null;
    try{
      const id=deviceId(), me=await deviceMe();
      let rotated=null;
      const r=await syncRowEdit(p,function(doc){ // the one sync loop (sync.js)
        if(doc&&doc.rotated){ rotated=doc; return null; }
        devState.doc=doc;
        return devicesNeedBeat(doc,id,me,Date.now())?devicesWithMe(doc,id,me,Date.now()):null;
      },{tries:3,onRefused:async function(row,attempt){ // the server takes no ':devices' row until supabase/migrations/20261106_sync_devices_key.sql is in
        if(attempt!==0||!await syncRowMissing(p))return false;
        devState.unsupported=true; return true;
      }});
      if(rotated)return await devicesFollow(rotated,id);
      if(r.wrote)devState.doc=r.doc;
    }catch(e){
      if(e&&e.removed)return await devicesTakenOff(); // this device's pass was cancelled: Remove on another device
      /* otherwise the devices list is a nicety; the lists sync without it */
    }
    devicesDraw();
    return null;
  };
  // the sync key changed on another device: take this device's hand-off, or stop syncing if there's none
  async function devicesFollow(doc,id){
    const r=doc.rotated||{}, by=(r.by&&r.by.name)||'another device';
    const sealed=r.handoff&&r.handoff[id];
    let raw=null;
    if(sealed){ try{ const k=await deviceKeys(); if(k.priv)raw=JSON.parse(await devicesOpen(k.priv,sealed)); }catch(e){ raw=null; } }
    // A hand-off only ever changes the key: the lists stay on the server they were on. Anyone who holds the old key
    // (a phone that was taken off sync) can write a hand-off of their own into this row, so one that names another
    // server, or another server's access key, is not followed: this device stops syncing and asks to be paired again.
    if(raw&&!devicesHandoffStays(raw,syncState.cfg))raw=null;
    clearInterval(syncState.pollTimer); clearTimeout(syncState.pushTimer); liveStop();
    syncState.docs={};
    if(raw&&normalizeSyncCfg(raw)){
      syncState.cfg=normalizeSyncCfg(raw);
      await syncCfgPersist(syncState.cfg);
      if(typeof syncFillForm==='function')syncFillForm();
      setSyncStatus('moved to the new sync key '+by+' made');
      return 'moved';
    }
    return devicesTakenOff(sealed?'the sync key changed and this device couldn’t open its copy: pair it again':'this device was taken off sync by '+by+'. Your tasks stay here; pair it again to sync');
  }

  /* ── the list in Settings ── */
  function devicesDraw(){
    if(typeof window.aloneDraw==='function')window.aloneDraw(); // a device syncing alone (device-alone.js)
    const box=document.getElementById('devicesBox'); if(!box)return;
    const on=!!devicesProfile();
    box.hidden=!on; if(!on)return;
    const list=document.getElementById('devicesList'), note=document.getElementById('devicesNote');
    list.textContent='';
    if(devState.unsupported){ note.textContent=(devState.notice&&devState.notice.until>Date.now()?devState.notice.text+' ':'')+'Your Supabase project needs one update before devices can show here: paste supabase/migrations/20261106_sync_devices_key.sql into its SQL Editor and press Run.'; return; }
    const items=devicesList(devState.doc,deviceId()), now=Date.now(), newest=devicesNewest(items);
    // what the last Remove / Rotate did stays here a while (the sync status line is overwritten by the next sync)
    const said=devState.notice&&devState.notice.until>now?devState.notice.text+' ':'';
    // one key change at a time: while one runs, nothing here starts another (a second one made a second new key,
    // and the devices ended up on different keys)
    const busy=!!syncState.rotating||!!devState.removing;
    // with two or more other devices, tick the ones to take off and they all go in one key change
    const others=items.filter(function(e){ return !e.me; }), several=others.length>1;
    const picked=devState.picked||(devState.picked={});
    Object.keys(picked).forEach(function(id){ if(!others.some(function(e){ return e.id===id; }))delete picked[id]; });
    note.textContent=said+(devState.removing?'Removing… ':busy?'Changing the sync key… ':'')+(items.length?'A device shows once it has synced on this version.'+(several?' To take off several, tick them and remove them together.':''):'Looking for devices…');
    items.forEach(function(e){
      const row=document.createElement('div'); row.className='device-row'; row.style.cssText='display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--hairline)';
      if(several&&!e.me){
        const c=document.createElement('input'); c.type='checkbox'; c.className='device-pick'; c.checked=!!picked[e.id]; c.disabled=busy;
        c.setAttribute('aria-label','Take '+(e.name||'this device')+' off sync');
        c.addEventListener('change',function(){ if(c.checked)picked[e.id]=1; else delete picked[e.id]; devicesDraw(); });
        row.appendChild(c);
      }
      const txt=document.createElement('div'); txt.className='device-text'; txt.style.cssText='flex:1;min-width:0';
      const nm=document.createElement('div'); nm.className='device-name'; nm.style.cssText='color:var(--ink)'; nm.textContent=e.name||'Unnamed device';
      if(e.me){ const t=document.createElement('span'); t.className='device-me mono'; t.style.cssText='margin-left:8px;font-size:11px;color:var(--accent)'; t.textContent='this device'; nm.appendChild(t); }
      const sub=document.createElement('div'); sub.className='device-sub mono'; sub.style.cssText='font-size:11px;color:var(--muted);margin-top:2px';
      sub.textContent=[devicesKindLabel(e),devicesVersionLabel(e,newest),e.me?null:devicesSeenLabel(e.seen,now),passState.live?(e.me||e.pass?null:'older version: stops syncing when a device is removed'):(e.pub?null:'pairs again after a key change')].filter(Boolean).join(' · ');
      txt.append(nm,sub); row.appendChild(txt);
      const b=document.createElement('button'); b.className='ghost mono'+(e.me?'':' danger');
      b.textContent=e.me?'Rename':'Remove';
      if(!e.me)b.disabled=busy;
      b.addEventListener('click',function(){ if(e.me)devicesRename(row,e); else devicesRemove([e]); });
      row.appendChild(b); list.appendChild(row);
    });
    const chosen=others.filter(function(e){ return picked[e.id]; });
    if(chosen.length){
      const row=document.createElement('div'); row.style.cssText='padding:10px 0;border-top:1px solid var(--hairline)';
      const b=document.createElement('button'); b.id='devicesRemovePicked'; b.className='ghost mono danger'; b.disabled=busy;
      b.textContent='Remove '+chosen.length+(chosen.length>1?' devices':' device');
      b.addEventListener('click',function(){ devicesRemove(chosen); });
      row.appendChild(b); list.appendChild(row);
    }
  }
  window.devicesDraw=devicesDraw;
  function devicesRename(row,e){
    row.textContent='';
    const inp=document.createElement('input'); inp.className='settings-inp'; inp.maxLength=60; inp.value=e.name||''; inp.style.flex='1';
    const save=document.createElement('button'); save.className='btn-accent'; save.textContent='Save';
    const done=async function(){
      const v=inp.value.trim();
      try{ if(v&&v!==devState.info.name)localStorage.setItem(DEV_NAME_KEY,v); else localStorage.removeItem(DEV_NAME_KEY); }catch(err){}
      devicesDraw(); syncNow(); // the new name goes up with this device's next heartbeat, which is now
    };
    save.addEventListener('click',done);
    inp.addEventListener('keydown',function(ev){ if(ev.key==='Enter')done(); else if(ev.key==='Escape')devicesDraw(); });
    row.append(inp,save); inp.focus(); inp.select();
  }
  /* Remove by pass: the server keeps the passes of the devices that stay and cancels every other one, then the
     removed devices leave the list. The sync key doesn't change, so nothing else has to move. */
  async function devicesRemoveByPass(ids){
    const p=syncState.cfg.personal, dp=devicesProfile();
    const doc=await syncPull(dp); // the list as it is now: a device that joined a minute ago keeps its pass
    const keep=devicesKeepPasses(doc&&doc.devices,ids,passIdOf(p.pass));
    const n=await syncRpc(p,'sync_pass_keep',{p_sync_key:await syncRowKey(p),p_keep:keep});
    if(!(n>=0))throw new Error('the server didn’t accept this device’s own pass');
    const r=await syncRowEdit(dp,function(cur){
      const dv=Object.assign({},(cur&&cur.devices)||{}); let changed=false;
      ids.forEach(function(id){ if(dv[id]){ delete dv[id]; changed=true; } });
      return changed?Object.assign({},cur,{v:1,devices:dv}):null;
    },{tries:4});
    if(r&&r.doc)devState.doc=r.doc;
  }
  /* Before a device is removed: what it means, in the page under the list, and a box to type REMOVE in. The
     Remove button there stays off until the word is typed. It sits outside the list, which is drawn again on
     every sync, so what he is typing is not wiped. */
  function devicesAskClose(){ const old=document.getElementById('devicesAsk'); if(old)old.remove(); }
  function devicesAsk(list,msg){
    devicesAskClose();
    const box=document.getElementById('devicesBox'); if(!box)return;
    const one=list.length===1;
    const ask=document.createElement('div'); ask.id='devicesAsk';
    ask.style.cssText='margin-top:12px;padding:12px;border:1px solid var(--hairline);border-radius:8px';
    const what=document.createElement('p'); what.className='settings-hint'; what.style.cssText='margin:0 0 10px;white-space:pre-line;color:var(--ink)'; what.textContent=msg;
    const how=document.createElement('p'); how.className='settings-hint'; how.style.cssText='margin:0 0 8px';
    how.textContent='To take '+(one?'it':'them')+' off sync, type '+DEVICES_REMOVE_WORD+' below.';
    const line=document.createElement('div'); line.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap';
    const inp=document.createElement('input'); inp.className='settings-inp'; inp.maxLength=12; inp.style.cssText='flex:1;min-width:120px';
    inp.setAttribute('aria-label','Type '+DEVICES_REMOVE_WORD+' to remove '+(one?'this device':'these devices')); inp.autocomplete='off'; inp.spellcheck=false;
    const go=document.createElement('button'); go.id='devicesAskGo'; go.className='ghost mono danger'; go.disabled=true;
    go.textContent='Remove '+(one?'device':list.length+' devices');
    const no=document.createElement('button'); no.className='ghost mono'; no.textContent='Cancel';
    const done=function(){ if(!devicesTypedRemove(inp.value))return; devicesAskClose(); devicesRemove(list,true); };
    inp.addEventListener('input',function(){ go.disabled=!devicesTypedRemove(inp.value); });
    inp.addEventListener('keydown',function(ev){ if(ev.key==='Enter')done(); else if(ev.key==='Escape')devicesAskClose(); });
    go.addEventListener('click',done);
    no.addEventListener('click',devicesAskClose);
    line.append(inp,go,no); ask.append(what,how,line); box.appendChild(ask);
    inp.focus();
  }
  async function devicesRemove(list,sure){ // one device or several; sure: he typed REMOVE for these (devicesAsk)
    if(syncState.rotating||devState.removing||!list.length)return;
    const ids=list.map(function(e){ return e.id; }), one=list.length===1;
    const others=devicesList(devState.doc,deviceId()).filter(function(x){ return !x.me&&ids.indexOf(x.id)<0; });
    if(passState.live){ // the server has this device's pass: theirs are cancelled and the sync key stays
      const names=devicesNames(list.map(function(e){ return e.name||'this device'; }));
      const stale=others.filter(function(x){ return !x.pass; }).map(function(x){ return x.name||'a device'; });
      if(!sure){ devicesAsk(list,'Remove '+names+' from sync?\n\n'+(one?'It stops':'They stop')+' syncing straight away (what is already on '+(one?'it':'them')+' stays there). Your other devices carry on as they are.'+(stale.length?'\n\nThese run an older version of the app and stop syncing too, until they are updated and paired again: '+stale.join(', ')+'.':'')); return; }
      devState.picked={}; devState.removing=true; devicesDraw();
      try{
        await devicesRemoveByPass(ids);
        if(window.aloneForget)window.aloneForget();
        const said=names+(one?' is':' are')+' off sync.';
        devState.notice={text:said,until:Date.now()+3*60000}; setSyncStatus(said);
      }catch(e){ setSyncStatus('couldn’t remove '+names+': '+e.message,true); }
      devState.removing=false; devicesDraw();
      return;
    }
    // no passes on this server: one new sync key that the removed devices never get
    const old=others.filter(function(x){ return !x.pub; }).map(function(x){ return x.name; });
    if(!sure){ devicesAsk(list,'Remove '+devicesNames(list.map(function(e){ return e.name||'this device'; }))+' from sync?\n\nYour lists move to a new sync key that '+(one?'it never gets, so it stops':'they never get, so they stop')+' syncing (what is already on '+(one?'it':'them')+' stays there). '+(others.length?'Your other devices move to the new key by themselves the next time they sync.':'')+(old.length?'\n\nThese need pairing again afterwards (they run an older version): '+old.join(', ')+'.':'')); return; }
    devState.picked={};
    syncRotateKey({remove:ids,confirmed:true});
  }
  document.addEventListener('DOMContentLoaded',devicesDraw);
}
