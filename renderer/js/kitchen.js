/* The Kitchen tab: what food he has (the pantry), the recipes he makes (and which ones he likes), meals he
   could make from what's there, and a shopping list for the meals he plans to make plus anything he adds to it
   himself (typed, or read from a photo of a list or an empty package: kitchen-photo.js).
   "Made it" takes a recipe's ingredients out of the pantry; what runs out can go on his grocery list.
   What the Agent buys on a grocery order goes back into the pantry (grocery-list.js applyListUpdate).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   This file is the page: drawing the tab, its sync row and the grocery list hand-offs. What it works with has no
   DOM in it and lives in the files loaded just before it: kitchen-food.js (units, names, ingredient lines),
   kitchen-data.js (the shape of state.kitchen, and merging), kitchen-meals.js (what he can make, cooking) and
   kitchen-shop.js (the shopping list, stocking the pantry).
   The views it draws are in the files loaded just before it too: kitchen-cards.js (Meals, and a recipe as a row),
   kitchen-ideas.js (Ideas from your pantry), kitchen-pantry.js (Pantry) and kitchen-recipes.js (Recipes, Shopping list).
   It loads after them because its last lines hand some of their functions to window by name.
   It syncs through its own row next to the personal list (syncKey+':kitchen'), merged like the Hours log:
   per id the newer updatedAt wins, a tombstone beats older copies. */
'use strict';

/* ══ the page ══ */
// portions: {recipe id: servings he's making this time}; findItem, findRec: what he typed in the two Find boxes
// undo: foods he marked out, last first; going: pantry ids tapped dark, waiting a moment before they leave
// recForm: the new-recipe form is open (it stays shut behind "New recipe" until he wants it)
const kitchenUI={view:'meals',follow:{},editing:null,recForm:false,recipeFilter:'all',afterCook:null,ideasBusy:false,ideasWhy:'',ideasQuiet:false,ideaOpen:{},aim:'',portions:{},findItem:'',findRec:'',undo:[],going:{},shown:{},asking:''};
function kSave(){ persist(); renderKitchen(); }
// while meal ideas or a follow-up are being asked: which AI it's waiting on now (main/kitchen-ai.js, a minute each)
if(window.desktop&&window.desktop.onKitchenAsking)window.desktop.onKitchenAsking(function(who){
  kitchenUI.asking=String(who||'').slice(0,40);
  if(kitchenUI.ideasBusy||Object.keys(kitchenUI.follow).some(function(k){ return kitchenUI.follow[k].busy; }))renderKitchen();
});
const kBrokenPics=new Set(); // pantry pictures that would not load this session; pantry-pictures.js replaces them
function kTomb(id){ state.kitchen.tombstones.push({id:id,deletedAt:Date.now()}); }

/* ── sync: syncKey+':kitchen' next to the personal list ── */
const kitchenSyncState={unsupported:false,err:null};
function kitchenProfile(){
  const p=syncState.cfg&&syncState.cfg.personal;
  return validProfile(p)?{url:p.url,key:p.key,syncKey:p.syncKey+':kitchen'}:null;
}
/* Called from sync.js syncNow, like familySync. → true when the pantry or recipes changed here. Never throws:
   the lists sync either way. The server takes no ':kitchen' row until
   supabase/migrations/20261119_sync_kitchen_key.sql is in; the tab says so. */
async function kitchenSync(){
  let changed=kAnswers(); // a meal photo's to-do he checked off, maybe on his phone (synced in just before this)
  const p=kitchenProfile(); if(!p||kitchenSyncState.unsupported)return changed;
  try{
    await syncRowEdit(p,function(doc){ // the one sync loop (sync.js)
      const r=mergeKitchenDocs(state.kitchen,doc);
      state.kitchen=r.merged;
      if(r.changedLocal)changed=true;
      const empty=!state.kitchen.items.length&&!state.kitchen.recipes.length;
      return doc?(r.changedRemote?kitchenDoc(state.kitchen):null):(empty?null:kitchenDoc(state.kitchen));
    },{onRefused:async function(row,attempt){ // refused outright: a database without the ':kitchen' key yet
      if(attempt!==0||!await syncRowMissing(p))return false;
      kitchenSyncState.unsupported=true; return true;
    }});
    kitchenSyncState.err=null;
  }catch(e){ kitchenSyncState.err=String((e&&e.message)||e); }
  if(state.activeTab==='kitchen'&&!changed)kSyncNote();
  if(typeof kpAfterSync==='function'&&kpAfterSync())changed=true; // phone photos: read one here, or use an answer (kitchen-photo.js)
  return changed;
}
function kSyncNote(){
  const n=$('kitSyncNote'); if(!n)return;
  const t=!kitchenProfile()?'':kitchenSyncState.unsupported?'Saved on this device only. To sync it, paste supabase/migrations/20261119_sync_kitchen_key.sql into its SQL Editor and press Run.'
    :kitchenSyncState.err?(/^sync paused/.test(kitchenSyncState.err)?'Sync paused. It picks up on its own.':'Kitchen sync: '+kitchenSyncState.err):'';
  n.textContent=t; n.hidden=!t;
}

/* ── his grocery list (grocery-list.js) ── */
// put them on the Agent's grocery list for the next order → how many, or -1 when there's no grocery task
function kitchenToGroceries(entries){
  const t=typeof groceryTask==='function'?groceryTask():null;
  if(!t)return -1;
  const list=normList(t.list);
  entries.forEach(function(e){
    const hit=list.find(function(x){ return sameFood(x.name.split(',')[0],e.name); });
    if(hit)hit.out=true;
    // a new one is for these meals, not a usual: it comes up again only if he adds it again (every 52 weeks)
    else list.push({name:e.name.charAt(0).toUpperCase()+e.name.slice(1)+(e.qty!=null?', '+kFmtQty(e.qty,e.unit):''),every:52,last:null,out:true});
  });
  t.list=list; touch();
  return entries.length;
}
// he put these in the pantry himself (typed or from a photo): they're not "ran out" on the grocery list any more
function kitchenBackIn(names){
  const t=typeof groceryTask==='function'?groceryTask():null;
  if(!t)return;
  const list=normList(t.list);
  if(kBackIn(list,names)){ t.list=list; touch(); }
}
// or as a to-do with a checklist, for the store run he does himself
function kitchenToTodo(entries,meals){
  const t={id:uid(),title:'Shopping list'+(meals.length?' for '+meals.slice(0,3).join(', ')+(meals.length>3?' and more':''):''),done:false,due:null,dueTime:null,tag:null,ws:'personal',
    pin:null,googleEventId:null,created:Date.now(),subs:entries.map(function(e){ return {id:uid(),title:(e.qty!=null?kFmtQty(e.qty,e.unit)+' ':'')+e.name,done:false,due:null}; })};
  state.tasks.push(t); persist();
  return t;
}
// grocery-list.js applyListUpdate: what the Agent bought
window.kitchenBought=function(names){
  if(!state.kitchen||!Array.isArray(names)||!names.length)return;
  const now=Date.now(), stocked=stockPantry(state.kitchen,names,now,uid);
  const dropped=dropFromShop(state.kitchen,names.map(function(e){ return e&&typeof e==='object'?e.name:e; }),now); // bought: off his own shopping list too
  if(stocked.length||dropped)persist();
};
// agent-results.js: the dish the Agent is buying for, with how to make it → the recipe saved, or null
window.kitchenAgentRecipe=function(rec){
  if(!state.kitchen)return null;
  const nr=saveAgentRecipe(state.kitchen,rec,Date.now(),uid);
  if(nr){ persist(); if(typeof renderKitchen==='function'&&state.activeTab==='kitchen')renderKitchen(); }
  return nr;
};
// "we're out of eggs" (grocery-list.js addToGroceries): out of the pantry too → the pantry names taken out
window.kitchenRanOut=function(names){
  if(!state.kitchen||!Array.isArray(names)||!names.length)return [];
  const gone=pantryRanOut(state.kitchen,names,Date.now());
  if(gone.length)kSave();
  return gone;
};

// "<food> is used up" checked on a meal photo's to-do (pantryAnswers): out of the pantry and onto the grocery list
function kAnswers(){
  const gone=pantryAnswers(state.kitchen,state.tasks,Date.now());
  if(!gone.length)return false;
  kitchenToGroceries(gone.map(function(g){ return {name:g.name,qty:null,unit:''}; }));
  persist();
  return true;
}

/* ── drawing ── */
function renderKitchen(){
  kAnswers();
  const view=$('kitchenView'); if(!view)return;
  if(!view.firstChild)kBuild(view); // built once, so what he's typing survives a sync landing mid-entry
  view.querySelectorAll('.kit-tab').forEach(function(b){ const on=b.dataset.v===kitchenUI.view; b.classList.toggle('on',on); b.setAttribute('aria-selected',String(on)); });
  ['meals','pantry','recipes','shop'].forEach(function(v){ $('kit-'+v).hidden=kitchenUI.view!==v; });
  // how many are in each, beside its name
  const counts={pantry:state.kitchen.items.length,recipes:state.kitchen.recipes.length,shop:shoppingList(state.kitchen).length};
  view.querySelectorAll('.kit-tab-n').forEach(function(n){ const c=counts[n.parentNode.dataset.v]; n.textContent=c?String(c):''; });
  kSyncNote();
  kDrawConnect();
  if(kitchenUI.view==='meals')kDrawMeals();
  else if(kitchenUI.view==='pantry')kDrawPantry();
  else if(kitchenUI.view==='recipes')kDrawRecipes();
  else kDrawShop();
}
function kBuild(view){
  view.innerHTML=
    '<div class="kit-tabs" role="tablist" aria-label="Kitchen">'+
      '<button type="button" class="kit-tab" data-v="meals" role="tab">Meals</button>'+
      '<button type="button" class="kit-tab" data-v="pantry" role="tab">Pantry<span class="kit-tab-n"></span></button>'+
      '<button type="button" class="kit-tab" data-v="recipes" role="tab">Recipes<span class="kit-tab-n"></span></button>'+
      '<button type="button" class="kit-tab" data-v="shop" role="tab">Shopping<span class="kit-tab-n"></span></button>'+
    '</div>'+
    '<div id="kitSyncNote" class="kit-note" hidden></div>'+
    '<div id="kitConnect"></div>'+
    '<section id="kit-meals"><div id="kitAfter"></div><div id="kitIdeas"></div><div id="kitMeals"></div><div id="kitWeek"></div></section>'+
    '<section id="kit-pantry" hidden>'+
      '<div class="kit-undo-bar" hidden><button id="kitUndo" type="button" class="ghost kit-undo" hidden>Undo</button></div>'+
      '<div class="kit-form kit-add"><input id="kitAddItem" class="sm kit-grow" placeholder="Add food you have: 2 lb chicken, eggs, 1 bag rice" aria-label="Add food">'+
      '<button id="kitAddItemBtn" class="btn-accent">Add</button></div>'+
      '<div id="kitPhotoFood"></div>'+
      '<input id="kitFindItem" class="sm kit-find" type="search" placeholder="Find in the pantry" aria-label="Find in the pantry" hidden>'+
      '<div id="kitPantry"></div></section>'+
    '<section id="kit-recipes" hidden>'+
      '<div class="kit-filter" role="radiogroup" aria-label="Which recipes">'+
        '<button type="button" class="kit-chip" data-f="all" role="radio">All</button>'+
        '<button type="button" class="kit-chip" data-f="liked" role="radio">Liked</button>'+
        '<input id="kitFindRec" class="sm kit-find" type="search" placeholder="Find a recipe or an ingredient" aria-label="Find a recipe">'+
        '<button id="kitRecNew" type="button" class="btn-accent kit-rec-new">New recipe</button>'+
      '</div>'+
      '<div id="kitRecForm" class="kit-form kit-recipe-form" hidden>'+
        '<input id="kitRecName" class="sm kit-grow" placeholder="Recipe name" aria-label="Recipe name">'+
        '<textarea id="kitRecIngs" class="sm" rows="5" placeholder="Ingredients, one per line:&#10;1 lb ground beef&#10;1 can kidney beans&#10;1 onion" aria-label="Ingredients"></textarea>'+
        '<textarea id="kitRecSteps" class="sm" rows="4" placeholder="How to make it, one step per line:&#10;Brown the beef with the onion&#10;Add the beans and simmer 20 minutes" aria-label="Steps"></textarea>'+
        '<div class="kit-form-btns"><button id="kitRecCancel" class="ghost">Cancel</button><button id="kitRecSave" class="btn-accent">Save recipe</button></div>'+
      '</div>'+
      '<div id="kitRecipes"></div></section>'+
    '<section id="kit-shop" hidden>'+
      '<div class="kit-form kit-add"><input id="kitAddShop" class="sm kit-grow" placeholder="Add to the list: milk, 2 lb apples, paper towels" aria-label="Add to the shopping list">'+
      '<button id="kitAddShopBtn" class="btn-accent">Add</button><span id="kitPhotoShop"></span></div>'+
      '<div id="kitShop"></div></section>';
  view.querySelectorAll('.kit-tab').forEach(function(b){ b.addEventListener('click',function(){ kitchenUI.view=b.dataset.v; renderKitchen(); }); });
  view.querySelectorAll('.kit-chip').forEach(function(b){ b.addEventListener('click',function(){ kitchenUI.recipeFilter=b.dataset.f; renderKitchen(); }); });
  $('kitUndo').addEventListener('click',kUndoOut);
  const addItem=function(){
    const inp=$('kitAddItem'), lines=kPantryLines(inp.value);
    if(!lines.length){ inp.focus(); return; }
    const now=Date.now();
    lines.forEach(function(i){
      const p=pantryFind(state.kitchen.items,i.name);
      if(!p){ state.kitchen.items.push({id:uid(),name:i.name,qty:i.qty,unit:i.unit,updatedAt:now}); return; }
      const more=i.qty==null||p.qty==null?null:kConvert(i.qty,i.unit,p.unit);
      if(more!=null)p.qty=kRound(p.qty+more); else if(i.qty!=null&&p.qty==null){ p.qty=i.qty; p.unit=i.unit; }
      p.updatedAt=now;
    });
    kitchenBackIn(lines.map(function(i){ return i.name; }));
    inp.value=''; kSave(); $('kitAddItem').focus();
  };
  $('kitAddItemBtn').addEventListener('click',addItem);
  $('kitAddItem').addEventListener('keydown',function(e){ if(e.key==='Enter')addItem(); });
  const addShop=function(){
    const inp=$('kitAddShop'), lines=inp.value.split(/\n|;|,/).map(function(x){ return x.trim(); }).filter(Boolean);
    if(!lines.length){ inp.focus(); return; }
    const added=addToShop(state.kitchen,lines,Date.now(),uid);
    inp.value=''; kSave(); $('kitAddShop').focus();
    if(added.length)voiceToast('On the shopping list: '+added.join(', '));
  };
  $('kitAddShopBtn').addEventListener('click',addShop);
  $('kitAddShop').addEventListener('keydown',function(e){ if(e.key==='Enter')addShop(); });
  // only the list is redrawn, so the box he's typing in keeps its place
  $('kitFindItem').addEventListener('input',function(){ kitchenUI.findItem=$('kitFindItem').value; kDrawPantry(); });
  $('kitFindRec').addEventListener('input',function(){ kitchenUI.findRec=$('kitFindRec').value; kDrawRecipes(); });
  $('kitRecSave').addEventListener('click',kSaveRecipe);
  $('kitRecCancel').addEventListener('click',function(){ kEditRecipe(null); });
  $('kitRecNew').addEventListener('click',function(){ kEditRecipe(null); kitchenUI.recForm=true; $('kitRecForm').hidden=false; $('kitRecNew').hidden=true; $('kitRecName').focus(); });
  $('kitRecName').addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); $('kitRecIngs').focus(); } });
}
/* The first time he opens Kitchen: what to connect so it fills itself in (an AI, a grocery store through the
   Agent, his phone), each with a button to the place it's set up. "Got it" puts it away for good on this
   device, with nothing left in its place. */
const KIT_CONNECT_KEY='tasks.kitchenConnect.v1';
function kConnectSeen(){ try{ return !!localStorage.getItem(KIT_CONNECT_KEY); }catch(e){ return false; } }
function kDrawConnect(){
  const box=$('kitConnect'); if(!box)return;
  box.innerHTML='';
  const desk=!!(window.desktop&&window.desktop.aiStatus);
  if(kConnectSeen())return;
  const card=el('div','kit-connect');
  card.appendChild(el('div','kit-connect-title','Connect Kitchen'));
  const step=function(head,text,label,go){
    const row=el('div','kit-connect-step');
    const words=el('div','kit-connect-words');
    words.appendChild(el('div','kit-connect-head',head));
    words.appendChild(el('div','kit-hint',text));
    row.appendChild(words);
    if(label){ const b=el('button','ghost',label); b.type='button'; b.addEventListener('click',go); row.appendChild(b); }
    card.appendChild(row);
  };
  const aiOn=desk&&typeof anyAiReady==='function'&&anyAiReady(); // welcome.js
  step('1. An AI'+(aiOn?': connected':''),
    desk?'Suggests meals from your pantry and reads food photos.'
        :'Suggests meals from your pantry and reads food photos. Needs Romulus open on your computer, or your AI keys on this phone.',
    desk?(aiOn?'AI settings':'Connect an AI'):'AI on this phone',
    function(){
      // Settings only lists the AIs with on/off switches, so with none connected the button signs in to
      // OpenRouter and makes a key, like the Agent tab's "Connect free" (wiring-ai.js quickConnectAi)
      if(!desk||aiOn||typeof window.quickConnectAi!=='function'){ openSettingsAt('agentGroup',desk?'aiSection':'aiPhoneSection'); return; }
      const b=this; b.disabled=true; b.textContent='Finish in your browser…';
      window.quickConnectAi().then(function(r){
        if(r&&r.ok){ kDrawConnect(); return; }
        b.disabled=false; b.textContent='Connect an AI';
        voiceToast('Didn’t connect'+(r&&r.error?': '+r.error:'')+'. Pick an AI in Settings instead.');
        openSettingsAt('agentGroup','aiSection');
      }).catch(function(){ b.disabled=false; b.textContent='Connect an AI'; openSettingsAt('agentGroup','aiSection'); });
    });
  step('2. Your grocery store',
    'What the Agent buys goes in your pantry. It asks before ordering.',
    'Open the Agent',
    function(){ switchTab('agent'); window.scrollTo(0,0); });
  // sync turns itself on at first start (hosted-sync.js hostedAutoStart); what's left is linking the other device once
  const synced=syncEnabled();
  step('3. Your '+(desk?'phone':'computer'),
    synced?'Kitchen already syncs. Add your '+(desk?'phone':'computer')+' once with a code and it stays the same on both.'
          :'Sync keeps Kitchen the same on every device.',
    synced?'Add a device':'Set up sync',
    function(){
      openSettingsAt(null,'syncSection');
      const add=synced&&$('pairAddBtn'), box=$('pairBox'); // pair.js: shows the code to enter on the other device
      if(add&&box&&box.hidden)add.click();
    });
  const done=el('button','btn-accent','Got it'); done.type='button';
  done.addEventListener('click',function(){ try{ localStorage.setItem(KIT_CONNECT_KEY,String(Date.now())); }catch(e){} kDrawConnect(); });
  const foot=el('div','kit-form-btns'); foot.appendChild(done); card.appendChild(foot);
  box.appendChild(card);
}
window.renderKitchen=renderKitchen;
window.kitchenSync=kitchenSync;
window.kitchenProfile=kitchenProfile;
window.kitchenFollowFailed=function(name,why){ kFollowState(String(name||'')).why=String(why||'').slice(0,300); };
// kitchen-photo.js kpCollect: the computer couldn't come up with the meal ideas this phone asked for
window.kitchenIdeasFailed=function(why){ kitchenUI.ideasWhy=String(why||'').slice(0,300); };
// also set on window by name for the other page scripts that call them: kitchen-photo.js (a food photo's items are
// off "ran out" on the grocery list, and a photo of one food is its picture), pantry-pictures.js (save and show
// what it found, replace pictures that won't load), shared-settings.js (the Connect card put away on another device)
window.kitchenBackIn=kitchenBackIn;
window.kSetOwnPic=kSetOwnPic;
window.kSave=kSave;
window.kBrokenPics=kBrokenPics;
window.kDrawConnect=kDrawConnect;
