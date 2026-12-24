/* A device that is syncing alone, said out loud. Every device writes when it was last seen into the ':devices'
   row (devices.js). A device left on a sync key of its own still syncs without an error: it reads and writes
   rows nobody else looks at, so nothing told him for weeks. Two signs show it, from either side:
   - 'me': this device has synced on ALONE_DAYS separate days and no other device's "seen" moved in that time.
     What it remembers of the others is kept here (localStorage), because a row on a key of its own may list
     this device only.
   - 'them': one device has been quiet for ALONE_QUIET_MS while another was seen in the last day.
   Either is only a maybe (a laptop left in a drawer looks the same), so the line says "if you have used it
   since", and "It's fine" puts it away until that device is seen again.
   The pure parts are module-loadable for test/device-alone.test.js. Loads after devices.js. */
'use strict';

const ALONE_DAYS=3;                       // days this device synced without hearing from any other
const ALONE_QUIET_MS=4*24*60*60*1000;     // one device quiet this long while another is fresh
const ALONE_FRESH_MS=24*60*60*1000;

function aloneDay(now){ return (typeof dayKey==='function'?dayKey:require('./util').dayKey)(now); }
function aloneOthers(doc,myId){
  const d=(doc&&doc.devices)||{};
  return Object.keys(d).filter(function(id){ return id!==myId; }).map(function(id){ return {id:id,name:d[id].name||'a device',seen:d[id].seen||0}; });
}
/* What this device remembers after one more sync: {at: the latest any other device was seen, names: theirs,
   days: the days this device has synced since without "at" moving}. */
function aloneRemember(mem,doc,myId,now){
  const m=mem&&typeof mem==='object'?mem:{};
  const others=aloneOthers(doc,myId);
  const at=others.reduce(function(a,e){ return Math.max(a,e.seen); },0);
  const today=aloneDay(now);
  if(at>(m.at||0))return {at:at,names:others.map(function(e){ return e.name; }).slice(0,6),days:[today]};
  if(!(m.at>0))return {at:0,names:[],days:[]}; // never had another device: nothing to miss
  const days=Array.isArray(m.days)?m.days.slice():[];
  if(days.indexOf(today)<0)days.push(today);
  return {at:m.at,names:Array.isArray(m.names)?m.names:[],days:days.slice(-ALONE_DAYS-1)};
}
/* → null, or {kind:'me'|'them', names, since, key}. key names this exact finding, for "It's fine". */
function aloneCheck(doc,myId,mem,now){
  if(!doc)return null; // nothing read this time (offline, sync off): no finding either way
  const others=aloneOthers(doc,myId);
  const fresh=others.some(function(e){ return now-e.seen<ALONE_FRESH_MS; });
  if(fresh){
    const quiet=others.filter(function(e){ return e.seen>0&&now-e.seen>ALONE_QUIET_MS; }).sort(function(a,b){ return b.seen-a.seen; });
    if(!quiet.length)return null;
    return {kind:'them',names:quiet.map(function(e){ return e.name; }),since:quiet[quiet.length-1].seen,
      key:'them:'+quiet.map(function(e){ return e.id+'@'+e.seen; }).sort().join(',')};
  }
  const m=mem||{};
  if(!(m.at>0)||!Array.isArray(m.days)||m.days.length<ALONE_DAYS)return null;
  return {kind:'me',names:(m.names||[]).slice(),since:m.at,key:'me:'+m.at};
}
function aloneNames(names){
  const n=names.slice(0,3);
  if(names.length>3)n.push('others');
  return n.length<2?(n[0]||''):n.slice(0,-1).join(', ')+' and '+n[n.length-1];
}
function aloneDate(ms){ return new Date(ms).toLocaleDateString('en-GB',{day:'numeric',month:'short'}); }
// the line he reads, and what its button says
function aloneText(w){
  const when=aloneDate(w.since);
  if(w.kind==='them'){
    const one=w.names.length===1;
    return {text:aloneNames(w.names)+(one?' has':' have')+' not synced since '+when+'. If you have used '+(one?'it':'them')+' since, '+(one?'it is':'they are')+' no longer on your lists: pair '+(one?'it':'them')+' again from this device.',button:'Add a device'};
  }
  return {text:'This device has not heard from '+(w.names.length?aloneNames(w.names):'your other devices')+' since '+when+'. If you have used '+(w.names.length===1?'it':'them')+' since, this device is syncing on its own: pair it again from another device (Settings, Device sync, Add a device).',button:'Open Device sync'};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={ALONE_DAYS,ALONE_QUIET_MS,aloneRemember,aloneCheck,aloneText,aloneNames};
} else {
  const ALONE_MEM_KEY='tasks.deviceAlone', ALONE_OK_KEY='tasks.deviceAlone.ok';
  const aloneGet=function(k){ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } };
  const aloneSet=function(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){ /* no storage here: the count starts over next time */ } };
  let aloneSeenDoc=null;
  // he took devices off sync himself (devices.js, settings.js): they are not missed. The next sync notes the ones still there
  window.aloneForget=function(){ aloneSet(ALONE_MEM_KEY,null); aloneSeenDoc=null; };
  /* Called by devicesDraw (devices.js) after every sync's look at the ':devices' row. */
  window.aloneDraw=function(){
    const bar=document.getElementById('aloneBar'); if(!bar)return;
    const on=typeof syncEnabled==='function'?syncEnabled():true;
    const doc=on&&window.devState&&!window.devState.unsupported?window.devState.doc:null;
    let found=null;
    if(doc&&typeof window.deviceId==='function'){
      const id=window.deviceId(), now=Date.now();
      let mem=aloneGet(ALONE_MEM_KEY);
      if(doc!==aloneSeenDoc){ aloneSeenDoc=doc; mem=aloneRemember(mem,doc,id,now); aloneSet(ALONE_MEM_KEY,mem); } // once per read, not per redraw
      found=aloneCheck(doc,id,mem,now);
      if(found&&aloneGet(ALONE_OK_KEY)===found.key)found=null;
    }
    bar.hidden=!found;
    const inSettings=document.getElementById('devicesAlone');
    if(inSettings){ inSettings.hidden=!found; inSettings.textContent=found?aloneText(found).text:''; }
    if(!found)return;
    const said=aloneText(found);
    document.getElementById('aloneText').textContent=said.text;
    const go=document.getElementById('aloneBtn'); go.textContent=said.button;
    go.onclick=function(){ if(typeof openSettingsAt==='function')openSettingsAt(null,'syncSection'); };
    document.getElementById('aloneOk').onclick=function(){ aloneSet(ALONE_OK_KEY,found.key); window.aloneDraw(); };
  };
}
