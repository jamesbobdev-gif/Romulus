/* The Kitchen tab's Pantry view (kitchen.js renderKitchen calls kDrawPantry): the food he has as picture
   cards by where it is kept, marking one out (and Undo), changing amounts, and a picture he took of an item.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   It is page code (it draws), so nothing here is loaded by a test; what can be tested is in kitchen-food.js,
   kitchen-data.js, kitchen-meals.js and kitchen-shop.js. */
'use strict';

// ran out: off the pantry and onto the grocery list, remembered so Undo (top right of the pantry) can put both back
function kOut(p){
  const t=typeof groceryTask==='function'?groceryTask():null;
  const hit=t&&normList(t.list).find(function(x){ return sameFood(x.name.split(',')[0],p.name); });
  const before=t?{had:!!hit,wasOut:!!(hit&&hit.out),names:normList(t.list).map(function(x){ return x.name; })}:null;
  state.kitchen.items=state.kitchen.items.filter(function(x){ return x.id!==p.id; }); kTomb(p.id);
  const n=kitchenToGroceries([{name:p.name,qty:null,unit:''}]);
  let added=null;
  if(t&&before&&!before.had){ const nl=normList(t.list); added=(nl.find(function(x){ return before.names.indexOf(x.name)===-1; })||{}).name||null; }
  kitchenUI.undo.push({item:Object.assign({},p),grocery:before?{had:before.had,wasOut:before.wasOut,added:added}:null});
  if(kitchenUI.undo.length>30)kitchenUI.undo.shift();
  voiceToast(n<0?p.name+' is out of the pantry':p.name+' is out: it’s on your grocery list for the next order');
  kSave();
}
function kUndoOut(){
  const u=kitchenUI.undo.pop(); if(!u)return;
  const p=Object.assign({},u.item,{updatedAt:Date.now()+1}); // newer than its tombstone, so sync keeps it
  state.kitchen.tombstones=state.kitchen.tombstones.filter(function(x){ return x.id!==p.id; });
  if(!state.kitchen.items.some(function(x){ return x.id===p.id; }))state.kitchen.items.push(p);
  const t=u.grocery&&typeof groceryTask==='function'?groceryTask():null;
  if(t){
    const list=normList(t.list);
    if(u.grocery.added)t.list=list.filter(function(x){ return !(x.name===u.grocery.added&&x.out); });
    else if(u.grocery.had&&!u.grocery.wasOut){ const hit=list.find(function(x){ return sameFood(x.name.split(',')[0],p.name); }); if(hit)hit.out=false; t.list=list; }
    touch();
  }
  voiceToast(p.name+' is back in the pantry');
  kSave();
}
function kDrawPantry(){
  const box=$('kitPantry'); box.innerHTML='';
  const last=kitchenUI.undo[kitchenUI.undo.length-1], undo=$('kitUndo');
  undo.hidden=!last; undo.parentNode.hidden=!last; undo.textContent=last?'Undo: '+last.item.name:'Undo';
  undo.title=last?'Put '+last.item.name+' back in the pantry and off the grocery list':'';
  if(typeof kpDraw==='function')kpDraw('food',$('kitPhotoFood')); // kitchen-photo.js
  const find=kitchenUI.findItem.trim();
  $('kitFindItem').hidden=state.kitchen.items.length<8&&!find; // a short list needs no search
  if(!state.kitchen.items.length){ box.appendChild(kEmpty('The pantry is empty. Add what you have above.')); return; }
  const items=state.kitchen.items.filter(function(p){ return !find||kMatch(p.name,find); }).sort(function(a,b){ return a.name.localeCompare(b.name); });
  if(!items.length){ box.appendChild(kEmpty('Nothing in the pantry matches that.')); return; }
  const setQty=function(p,n){ p.qty=n; if(n==null)p.unit=''; p.updatedAt=Date.now(); kSave(); };
  // grouped by where it's kept (kPlaceOf: what he picked, or a guess from the name)
  KITCHEN_PLACES.forEach(function(place){
   const group=items.filter(function(p){ return kPlaceOf(p)===place; });
   if(!group.length)return;
   box.appendChild(el('div','kit-k kit-sec',KITCHEN_PLACE_NAMES[place]+' · '+group.length));
   const grid=el('div','kit-grid'); box.appendChild(grid);
   group.forEach(function(p){
    // a card like the grocery order's: lit = we have some; tap it dark = none left, and after a moment it
    // leaves for the grocery list (tap again before then to keep it). Its own controls don't toggle it.
    const going=!!kitchenUI.going[p.id];
    const card=el('div','kit-tile'+(going?' off':'')); card.tabIndex=0; card.setAttribute('role','button');
    card.setAttribute('aria-pressed',String(!going)); card.setAttribute('aria-label',p.name+(going?': none left':': have some'));
    card.title=going?'Tap to keep it':'Tap when you have none left';
    const pic=el('div','kit-tile-pic');
    const letter=function(){ pic.textContent=p.name.charAt(0).toUpperCase(); };
    if(p.image&&/^https:\/\//i.test(String(p.image))){ // the picture from the order it came on
      const im=document.createElement('img'); im.alt=''; im.loading='lazy'; im.referrerPolicy='no-referrer';
      if(typeof attSrc==='function')attSrc(im,p.image); else im.src=p.image; // one he took is encrypted in his storage (att-seal.js)
      im.addEventListener('error',function(){ // a dead picture: show the letter, and let pantry-pictures.js find another
        im.remove(); letter();
        if(!kBrokenPics.has(String(p.image))){ kBrokenPics.add(String(p.image)); if(typeof window.ppFillSoon==='function')window.ppFillSoon(); }
      }); pic.appendChild(im);
    } else letter();
    card.appendChild(pic);
    card.appendChild(el('span','kit-tile-check','✓'));
    card.appendChild(el('div','kit-tile-name',p.name));
    const stop=function(e){ e.stopPropagation(); };
    const amt=el('div','kit-tile-amt');
    const less=kNudge(p.qty,p.unit,-1);
    const minus=el('button','kit-step','−'); minus.type='button'; minus.disabled=p.qty==null||going;
    minus.setAttribute('aria-label','Less '+p.name); minus.title=less===0?'The last of it: moves it to the grocery list':'A bit less';
    minus.addEventListener('click',function(e){ stop(e); if(less===0)kOut(p); else if(less!=null)setQty(p,less); });
    const plus=el('button','kit-step','+'); plus.type='button'; plus.disabled=going; plus.setAttribute('aria-label','More '+p.name); plus.title='A bit more';
    plus.addEventListener('click',function(e){ stop(e); setQty(p,kNudge(p.qty,p.unit,1)); });
    const q=el('input','sm kit-qty'); q.value=p.qty!=null?kFmtQty(p.qty,p.unit):''; q.placeholder='some'; q.setAttribute('aria-label','How much '+p.name);
    q.title='How much you have, like 2 lb or 6'; q.disabled=going;
    const setQ=function(){
      const v=q.value.trim(), i=v?parseIngredient(v+' x'):null;
      const nq=i&&i.qty!=null?i.qty:null, nu=i&&i.qty!=null?i.unit:'';
      if(nq===p.qty&&nu===p.unit)return;
      p.qty=nq; p.unit=nu; p.updatedAt=Date.now(); kSave();
    };
    q.addEventListener('click',stop); q.addEventListener('change',setQ);
    q.addEventListener('keydown',function(e){ stop(e); if(e.key==='Enter')q.blur(); });
    amt.appendChild(minus); amt.appendChild(q); amt.appendChild(plus); card.appendChild(amt);
    const w=document.createElement('select'); w.className='kit-where'; w.setAttribute('aria-label','Where '+p.name+' is kept'); w.title='Where it’s kept';
    KITCHEN_PLACES.forEach(function(x){ const o=document.createElement('option'); o.value=x; o.textContent=KITCHEN_PLACE_NAMES[x]; w.appendChild(o); });
    w.value=place; w.disabled=going;
    w.addEventListener('click',stop); w.addEventListener('keydown',stop);
    w.addEventListener('change',function(e){ stop(e); p.where=w.value; p.updatedAt=Date.now(); kSave(); });
    card.appendChild(w);
    const del=iconBtn(I.x,'Remove '+p.name+' without adding it to the grocery list'); del.classList.add('kit-tile-del');
    del.addEventListener('click',function(e){ stop(e); state.kitchen.items=state.kitchen.items.filter(function(x){ return x.id!==p.id; }); kTomb(p.id); kSave(); });
    card.appendChild(del);
    // his own picture of it: the camera on a phone, a file on a computer
    const cam=iconBtn(I.camera,'Take a picture of '+p.name); cam.classList.add('kit-tile-cam');
    cam.title=kitchenUI.picBusy===p.id?'Saving the picture…':'Take a picture of it';
    cam.disabled=going||!!kitchenUI.picBusy;
    const pick=document.createElement('input'); pick.type='file'; pick.accept='image/*'; pick.hidden=true;
    pick.setAttribute('capture','environment');
    pick.addEventListener('click',stop);
    pick.addEventListener('change',function(){ const f=pick.files&&pick.files[0]; pick.value=''; if(f)kTakePic(p.id,f); });
    cam.addEventListener('click',function(e){ stop(e); pick.click(); });
    card.appendChild(cam); card.appendChild(pick);
    const toggle=function(){
      if(kitchenUI.going[p.id]){ clearTimeout(kitchenUI.going[p.id]); delete kitchenUI.going[p.id]; }
      else kitchenUI.going[p.id]=setTimeout(function(){
        delete kitchenUI.going[p.id];
        const live=state.kitchen.items.find(function(x){ return x.id===p.id; });
        if(live)kOut(live); else renderKitchen();
      },1500);
      if(typeof buzz==='function')buzz('tap');
      renderKitchen();
    };
    card.addEventListener('click',toggle);
    card.addEventListener('keydown',function(e){ if(e.target===card&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); toggle(); } });
    grid.appendChild(card);
   });
  });
}
/* a picture he took of a pantry item (its camera button, or a photo of just that one food: kitchen-photo.js):
   made small, put in his own storage (agent-chat.js uploadAttachment, like a task's photos) and kept as the
   item's picture on every device; pantry-pictures.js never replaces it. file: a picture file, or a url already
   in his storage. → true when it was saved */
async function kSetOwnPic(id,file){
  let url=typeof file==='string'?file:null;
  if(!url){
    if(typeof attachProfile!=='function'||!attachProfile()||typeof uploadAttachment!=='function')
      throw new Error('Turn on sync in Settings to keep your own pictures');
    url=await uploadAttachment(await kSmallPic(file));
  }
  const p=state.kitchen.items.find(function(i){ return i.id===id; });
  if(!p||!kPic(url))return false;
  p.image=String(url).slice(0,600); p.picOwn=true; p.updatedAt=Date.now(); kSave();
  return true;
}
async function kTakePic(id,file){
  if(kitchenUI.picBusy)return;
  kitchenUI.picBusy=id; renderKitchen();
  try{ if(await kSetOwnPic(id,file))voiceToast('Picture saved'); }
  catch(e){ voiceToast(e&&/^Turn on sync/.test(e.message)?e.message:'Couldn’t save the picture: '+(e&&e.message||e)); }
  kitchenUI.picBusy=''; renderKitchen();
}
// a picture → a JPEG blob at most 600 px on its long side: plenty for a pantry card, small to sync
function kSmallPic(file){ return pictureBlob(file,600,'that isn’t a picture'); }
