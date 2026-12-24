/* The Kitchen tab's "Ideas from your pantry" (kitchen.js renderKitchen calls kDrawIdeas): asking his AIs for
   meals from what he has, on this computer, on a phone with its own AI keys, or through a computer from a phone
   with none; the follow-up questions on one idea; and the idea cards.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   It is page code (it draws), so nothing here is loaded by a test; what can be tested is in kitchen-food.js,
   kitchen-data.js, kitchen-meals.js and kitchen-shop.js. */
'use strict';

/* ── Ideas from your pantry: his AIs suggest meals from what he has (main/kitchen-ai.js, agent/meal-ideas.js).
   The last ideas are kept in state.kitchen.ideas, so they're there after a restart and on his other devices.
   The phone has no AI of its own: it leaves an ask in the synced kitchen row and a computer answers it
   (kitchen-photo.js kpServe). What each idea is missing is worked out here against the pantry.
   They're asked for on their own the first time he opens Meals, sized to his Food plan (health.js); the box above
   them is for a different aim this time, with suggestions dropping down as he types (kitchen-aim.js). */
// his Food plan while it runs ({kcal, protein, carbs, fat} per day, from the Health tab), or null. Also null until
// he has said an AI may have it (health-consent.js): the ideas are not sized to it then, so nothing here says they are
function kPlan(){
  const p=typeof healthPlan==='function'?healthPlan():null;
  if(!p||!healthAiOk())return null;
  const left=typeof macroPlanDaysLeft==='function'?macroPlanDaysLeft(p,healthYmd(new Date())):null; // null: until he changes it
  return left!=null&&left<=0?null:p;
}
function kIdeasLocal(){ return !!(window.desktop&&window.desktop.kitchenIdeas); }
// the phone with his AI keys copied over (phone-ai.js): it asks them itself, no computer needed
function kIdeasPhoneAi(){ return !kIdeasLocal()&&!!(window.phoneAi&&window.phoneAi.ready())&&typeof mealIdeasParse==='function'; }
function kIdeasRemote(){ return !kIdeasLocal()&&!kIdeasPhoneAi()&&!!kitchenProfile()&&typeof kpMe==='function'&&typeof kpMyAsks==='function'; }
/* the phone's own ask, the same one main/kitchen-ai.js sends (meal-ideas.js): his pantry, recipes, usual groceries,
   preferences (the synced ':prefs' row, when this phone has the Agent's sync) and Food plan → {meals, via} or {why} */
async function kIdeasOnPhone(aim){
  const k=state.kitchen;
  let prefs='';
  try{ const p=typeof prefsProfile==='function'&&prefsProfile(); if(p){ const r=await syncPullRow(p); prefs=(r&&r.doc&&r.doc.text)||''; } }catch(e){}
  const t=typeof groceryTask==='function'?groceryTask():null;
  const q=mealIdeasPrompt()+'\n'+mealIdeasInput({
    pantry:k.items.map(function(i){ return {name:i.name,qty:i.qty,unit:i.unit}; }),
    recipes:k.recipes.map(function(x){ return {name:x.name,liked:x.liked}; }),
    usual:t?normList(t.list).map(function(x){ return x.name; }):[], prefs:prefs, aim:aim, plan:kPlan()});
  const r=await window.phoneAi.ask(q,null,6000); // room for six whole recipes
  if(!r||!r.text)return {why:(r&&r.why)||'No answer.'};
  const meals=mealIdeasParse(r.text);
  return meals.length?{meals:meals,via:r.via}:{meals:[],via:r.via,quiet:true}; // like the computer's: no message for this
}
function kIdeasWaiting(){ return kIdeasRemote()&&kpMyAsks().some(function(a){ return a.mode==='ideas'&&(a.state==='waiting'||a.state==='reading'); }); }
function kIdeasAgo(at){
  const d=new Date(at); d.setHours(0,0,0,0);
  const days=Math.round((todayStart()-d)/864e5);
  return days<=0?'today':days===1?'yesterday':days+' days ago';
}
/* Meals opens with ideas already in it: when the Meals view is on screen, the pantry has food, and there are no
   ideas from today that still fit, ask once on its own. Once per pantry per day per session, and never again
   after a failed ask, so a broken AI isn't asked on every redraw. */
function kAutoIdeas(){
  const k=state.kitchen, view=$('kitchenView');
  if(kitchenUI.view!=='meals'||!view||state.activeTab!=='kitchen')return; // only when he's looking at it
  if(!k.items.length||kitchenUI.ideasBusy||kitchenUI.ideasWhy||kitchenUI.ideasQuiet||kIdeasWaiting())return;
  if(!kIdeasLocal()&&!kIdeasPhoneAi()&&!kIdeasRemote())return;
  const ideas=k.ideas;
  if(ideas&&kIdeasAgo(ideas.at)==='today'&&ideas.meals.some(function(m){ return kIdeaShown(k.items,m); }))return;
  const key=todayStart()+'|'+k.items.map(function(i){ return i.name.toLowerCase(); }).sort().join(',');
  if(kitchenUI.autoAsked===key)return;
  kitchenUI.autoAsked=key;
  setTimeout(function(){ kAskIdeas(true); },0); // after this draw finishes
}
async function kAskIdeas(auto){
  if(kitchenUI.ideasBusy)return;
  if(!kIdeasLocal()&&!kIdeasPhoneAi()){
    if(!kIdeasRemote()||kIdeasWaiting())return;
    const now=Date.now();
    if(!Array.isArray(state.kitchen.asks))state.kitchen.asks=[];
    state.kitchen.asks.push({id:uid(),mode:'ideas',url:'',said:kitchenUI.aim.trim().slice(0,300),from:kpMe(),at:now,updatedAt:now,state:'waiting',reader:'',readAt:0,why:''});
    kitchenUI.ideasWhy=''; kSave(); if(auto!==true)voiceToast('Sent to your computer to think of meals');
    return;
  }
  kitchenUI.ideasBusy=true; kitchenUI.ideasWhy=''; kitchenUI.asking=''; renderKitchen();
  if(kitchenUI.aim.trim()&&typeof kAimSave==='function')kAimSave(kitchenUI.aim);
  try{
    const k=state.kitchen;
    const r=!kIdeasLocal()?await kIdeasOnPhone(kitchenUI.aim):await window.desktop.kitchenIdeas({
      pantry:k.items.map(function(i){ return {name:i.name,qty:i.qty,unit:i.unit}; }),
      recipes:k.recipes.map(function(x){ return {name:x.name,liked:x.liked}; }),
      aim:kitchenUI.aim, plan:kPlan(), healthAi:healthAiNow()});
    const fit=r&&r.meals?kIdeasCanMake(state.kitchen.items,r.meals):[];
    if(fit.length){ state.kitchen.ideas={at:Date.now(),via:r.via||'',aim:kitchenUI.aim.trim().slice(0,300),meals:kKeepTalked(state.kitchen.ideas,fit)}; persist(); }
    else if(r&&r.quiet)kitchenUI.ideasQuiet=true; // the AI answered without meals: no message, and no more asking on its own
    else kitchenUI.ideasWhy=r&&r.meals&&r.meals.length?'Every idea needed something you don’t have. Try again.':(r&&r.why)||'No ideas came back. Try again.';
  }catch(e){ kitchenUI.ideasWhy='Couldn’t ask your AIs: '+(e&&e.message||e); }
  kitchenUI.ideasBusy=false; renderKitchen();
}
/* a follow-up on one idea: kitchenUI.follow[name] = {text he's typing, busy, why}. On a phone it goes to a
   computer as an ideas ask with meal set (kitchen-photo.js kpServe answers it) */
function kFollowState(name){ const k=name.toLowerCase(); return kitchenUI.follow[k]||(kitchenUI.follow[k]={text:'',busy:false,why:''}); }
function kFollowWaiting(name){
  return kIdeasRemote()&&kpMyAsks().some(function(a){ return a.mode==='ideas'&&a.meal&&a.meal.toLowerCase()===name.toLowerCase()&&(a.state==='waiting'||a.state==='reading'); });
}
async function kAskFollow(m){
  const f=kFollowState(m.name), said=f.text.trim().slice(0,300);
  if(!said||f.busy)return;
  f.why='';
  if(!kIdeasLocal()){
    if(!kIdeasRemote()||kFollowWaiting(m.name))return;
    const now=Date.now();
    if(!Array.isArray(state.kitchen.asks))state.kitchen.asks=[];
    state.kitchen.asks.push({id:uid(),mode:'ideas',meal:m.name,url:'',said:said,from:kpMe(),at:now,updatedAt:now,state:'waiting',reader:'',readAt:0,why:''});
    f.text=''; kSave(); return;
  }
  f.busy=true; kitchenUI.asking=''; renderKitchen();
  try{
    const r=await window.desktop.kitchenIdeas({pantry:state.kitchen.items.map(function(i){ return {name:i.name,qty:i.qty,unit:i.unit}; }),
      follow:{meal:{name:m.name,why:m.why,ingredients:m.ingredients,steps:m.steps},talk:m.talk||[],said:said}});
    if(r&&!r.why){ state.kitchen.ideas=kIdeaFollowed(state.kitchen.ideas,m.name,said,r,Date.now()); f.text=''; persist(); }
    else f.why=(r&&r.why)||'No answer. Try again.';
  }catch(e){ f.why='Couldn’t ask your AIs: '+(e&&e.message||e); }
  f.busy=false; renderKitchen();
}
// what he asked about an idea and what came back, then the box to ask more (can: this device can ask)
function kDrawFollow(m,card,can){
  (m.talk||[]).forEach(function(t){
    const row=el('div','kit-talk');
    row.appendChild(el('div','kit-talk-q',t.q)); row.appendChild(el('div','kit-card-sub',t.a));
    card.appendChild(row);
  });
  if(!can)return;
  const f=kFollowState(m.name), waiting=kFollowWaiting(m.name);
  const form=el('div','kit-form kit-follow');
  const box=document.createElement('input'); box.className='sm kit-grow'; box.value=f.text;
  box.placeholder='Ask or change it: add rice, make it spicier'; box.setAttribute('aria-label','Ask about '+m.name);
  box.addEventListener('input',function(){ f.text=box.value.slice(0,300); });
  box.addEventListener('keydown',function(e){ if(e.key==='Enter')kAskFollow(m); });
  const go=el('button','ghost',f.busy?(kitchenUI.asking?'Asking '+kitchenUI.asking+'…':'Thinking…'):waiting?'Asked your computer…':'Ask');
  go.disabled=f.busy||waiting;
  go.addEventListener('click',function(){ kAskFollow(m); });
  form.appendChild(box); form.appendChild(go); card.appendChild(form);
  if(f.why)card.appendChild(el('div','kit-hint',f.why));
}
function kIdeaSaved(m){ return state.kitchen.recipes.some(function(r){ return r.name.toLowerCase()===m.name.toLowerCase(); }); }
function kDrawIdeas(){
  const box=$('kitIdeas'); if(!box)return;
  const ideas=state.kitchen.ideas, can=kIdeasLocal()||kIdeasPhoneAi()||kIdeasRemote(), waiting=kIdeasWaiting();
  if(!can&&!ideas){ box.innerHTML=''; return; }
  const old=$('kitAim'), typing=!!old&&document.activeElement===old; // a redraw mid-typing keeps his place
  const caret=typing?old.selectionStart:0;
  box.innerHTML='';
  // one line and nothing else: the aim box and the button
  const head=el('div','kit-ideas-head');
  const busy=kitchenUI.ideasBusy;
  const go=el('button','btn-accent kit-ideas-go'+(busy||waiting?' kit-spin':''),busy?(kitchenUI.asking?'Asking '+kitchenUI.asking:'Thinking'):waiting?'Asked your computer':ideas?'New ideas':'Suggest meals');
  go.disabled=busy||waiting||!state.kitchen.items.length; go.hidden=!can;
  go.addEventListener('click',function(){ kitchenUI.ideasWhy=''; kitchenUI.ideasQuiet=false; kAskIdeas(); });
  const aim=document.createElement('input'); aim.className='sm kit-aim'; aim.id='kitAim'; aim.value=kitchenUI.aim; aim.hidden=!can;
  aim.placeholder='Aim: high protein, quick'; aim.setAttribute('aria-label','What to aim for');
  aim.addEventListener('input',function(){ kitchenUI.aim=aim.value.slice(0,300); });
  const field=el('div','kit-aim-wrap'); field.hidden=!can; field.appendChild(aim); head.appendChild(field); head.appendChild(go); box.appendChild(head);
  if(typing){ aim.focus(); aim.setSelectionRange(caret,caret); } // before the drop-down listens, so it stays shut
  const plan=kPlan();
  const pickAim=function(text){ kitchenUI.aim=String(text||'').slice(0,300); aim.value=kitchenUI.aim; kitchenUI.ideasWhy=''; kitchenUI.ideasQuiet=false; if(state.kitchen.items.length)kAskIdeas(); };
  // suggestions drop down as he types (kitchen-aim.js); Enter or a pick asks right away
  if(can&&typeof kAimBox==='function')kAimBox(aim,function(){ return {pantry:state.kitchen.items.map(function(i){ return i.name; }),plan:plan}; },pickAim);
  else aim.addEventListener('keydown',function(e){ if(e.key==='Enter')kAskIdeas(); });
  box.classList.toggle('kit-ideas-stale',!!(busy&&ideas)); // old ideas fade while new ones come
  if(!state.kitchen.items.length&&!ideas){ box.appendChild(kEmpty('Add food under Pantry to get meal ideas.')); return; }
  if(waiting)kpDrawWaiting('ideas',box); // kitchen-photo.js
  kAutoIdeas();
  if(kitchenUI.ideasBusy&&!ideas)box.appendChild(kEmpty('Thinking of meals…'));
  if(kitchenUI.ideasBusy)box.appendChild(el('div','kit-hint','Each AI gets up to a minute; a slow one is skipped for the next.'));
  if(kitchenUI.ideasWhy)box.appendChild(kEmpty(kitchenUI.ideasWhy));
  const fit=ideas?ideas.meals.filter(function(m){ return kIdeaShown(state.kitchen.items,m); }):[]; // the pantry may have changed since
  if(ideas&&!fit.length)box.appendChild(kEmpty('None fit your pantry now. Ask for new ideas.'));
  const list=fit.length?kBox(box,'Ideas from your pantry',ideas&&ideas.at?kIdeasAgo(ideas.at):''):null;
  fit.forEach(function(m){
    const ings=m.ingredients.map(parseIngredient).filter(Boolean);
    const missing=ings.filter(function(i){ return !ingredientStatus(state.kitchen.items,i).have; });
    // shut, a row is its name (and what's missing); a tap opens the rest
    const key=m.name.toLowerCase(), card=el('div','kit-item'+(kitchenUI.ideaOpen[key]?' open':''));
    const top=el('button','kit-item-head'); top.type='button';
    const nm=el('span','kit-item-name',m.name);
    if(!missing.length){ const ok=el('span','kit-have-all'); ok.title='You have everything for this'; ok.setAttribute('role','img'); ok.setAttribute('aria-label','You have everything for this'); nm.appendChild(ok); }
    top.appendChild(nm);
    top.appendChild(el('span','kit-item-sub',missing.length?'Need '+missing.map(function(i){ return i.name; }).join(', '):(m.why||'You have everything')));
    const row=el('div','kit-item-row'); row.appendChild(top); card.appendChild(row);
    const more=el('div','kit-item-more'); more.hidden=!kitchenUI.ideaOpen[key]; top.setAttribute('aria-expanded',String(!more.hidden));
    top.addEventListener('click',function(){ more.hidden=!more.hidden; kitchenUI.ideaOpen[key]=!more.hidden; card.classList.toggle('open',!more.hidden); top.setAttribute('aria-expanded',String(!more.hidden)); });
    if(m.why&&missing.length)more.appendChild(el('div','kit-card-sub',m.why));
    more.appendChild(el('div','kit-k','Ingredients'));
    const ul=document.createElement('ul'); ul.className='kit-drop-ings'; m.ingredients.forEach(function(x){ ul.appendChild(el('li','',x)); }); more.appendChild(ul);
    if(m.steps.length)more.appendChild(el('div','kit-k','Steps'));
    if(m.steps.length){ const ol=document.createElement('ol'); ol.className='kit-idea-steps'; m.steps.forEach(function(st){ ol.appendChild(el('li','',st)); }); more.appendChild(ol); }
    card.appendChild(more);
    kDrawFollow(m,more,kIdeasLocal()||kIdeasRemote());
    const btns=el('div','kit-card-btns');
    const saved=kIdeaSaved(m), save=el('button',saved?'ghost':'btn-accent',saved?'Saved':'Save');
    save.disabled=saved;
    save.addEventListener('click',function(){
      if(kIdeaSaved(m))return;
      const nr={id:uid(),name:m.name.slice(0,100),ingredients:ings.slice(0,60),liked:false,planned:false,made:[],updatedAt:Date.now()};
      const st=kSteps(m.steps); if(st.length)nr.steps=st;
      state.kitchen.recipes.push(nr);
      kSave(); voiceToast(m.name+' saved to your recipes');
    });
    btns.appendChild(save); more.appendChild(btns);
    list.appendChild(card);
  });
}
