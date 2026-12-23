/* The Kitchen tab's Meals view and the pieces a recipe is drawn from (kitchen.js renderKitchen calls kDrawMeals):
   the Like and Plan buttons, how many meals he's making, a section card, one recipe as a row, "Made it" and what
   follows it (undo, what ran out), and the recipes he can make now or is a few things short of.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   It is page code (it draws), so nothing here is loaded by a test; what can be tested is in kitchen-food.js,
   kitchen-data.js, kitchen-meals.js and kitchen-shop.js. */
'use strict';

function kEmpty(text){ return el('div','kit-empty',text); }
function kLikeBtn(r){
  const b=el('button','kit-like'+(r.liked?' on':''),r.liked?'Liked':'Like');
  b.setAttribute('aria-pressed',String(r.liked)); b.title=r.liked?'You like this one (tap to undo)':'Mark as a meal you like';
  b.addEventListener('click',function(){ r.liked=!r.liked; r.updatedAt=Date.now(); kSave(); });
  return b;
}
function kPlanBtn(r){
  const b=el('button','kit-plan'+(r.planned?' on':''),r.planned?'On the plan':'Plan it');
  b.setAttribute('aria-pressed',String(r.planned)); b.title=r.planned?'Take it off the shopping list':'Puts what you don’t have on the shopping list';
  b.addEventListener('click',function(){
    r.planned=!r.planned; r.updatedAt=Date.now();
    if(r.planned){ // picked: the pantry is checked, and what's not there goes on the grocery list for the next order
      const need=planNeeds(state.kitchen,r), n=need.length?kitchenToGroceries(need):0;
      const names=need.map(function(e){ return e.name; }).join(', ');
      voiceToast(!need.length?r.name+': you have everything for it'
        :n<0?r.name+' needs: '+names+'. They’re on the shopping list. No grocery list yet. Ask the Agent for groceries once.'
        :'On your grocery list for '+r.name+': '+names);
    }
    kSave();
  });
  return b;
}
// how many meals he's making: what he picked on the card, or what the recipe is written for.
// (The stored field is still called servings; one serving is one meal.)
function kPortion(r){ return kitchenUI.portions[r.id]||r.servings||1; }
function kMeals(n){ return n+(n===1?' meal':' meals'); }
function kPortionBox(r){
  const l=el('label','kit-check kit-portion','Meals');
  const i=el('input','sm kit-serv'); i.type='number'; i.min='1'; i.max='99'; i.inputMode='numeric'; i.value=kPortion(r);
  i.title='Meals you’re making';
  i.addEventListener('change',function(){
    const n=Math.round(Number(i.value));
    if(n>=1&&n<100&&n!==(r.servings||1))kitchenUI.portions[r.id]=n; else delete kitchenUI.portions[r.id];
    renderKitchen();
  });
  l.appendChild(i);
  return l;
}
/* A section of the tab: a card with a title (and a few words beside it) → the card, to put rows in */
function kBox(parent,title,aside){
  const box=el('div','kit-box');
  if(title){ const h=el('div','kit-box-head'); h.appendChild(el('h3',null,title)); if(aside)h.appendChild(el('span','kit-box-aside',aside)); box.appendChild(h); }
  parent.appendChild(box);
  return box;
}
/* One recipe as a row: its name and one line under it, with "Made it" beside it when he can make it now. A tap on
   the name opens the rest under it: the ingredients for the meals picked, the steps, and the smaller buttons.
   Which ones are open is kept in kitchenUI.shown across redraws. more(btns): extra buttons for the open row */
function kRecipeItem(r,sub,canMake,more){
  const open=!!kitchenUI.shown[r.id];
  const item=el('div','kit-item'+(open?' open':''));
  const row=el('div','kit-item-row');
  const head=el('button','kit-item-head'); head.type='button'; head.setAttribute('aria-expanded',String(open));
  const name=el('span','kit-item-name',r.name);
  if(r.liked)name.appendChild(el('span','kit-tag','Liked'));
  if(r.planned)name.appendChild(el('span','kit-tag plan','Planned'));
  head.appendChild(name);
  if(sub)head.appendChild(el('span','kit-item-sub',sub));
  row.appendChild(head);
  if(canMake)row.appendChild(kMadeBtn(r));
  item.appendChild(row);
  const panel=el('div','kit-item-more'); panel.hidden=!open;
  const ings=kScale(r.ingredients,kPortion(r)/(r.servings||1));
  panel.appendChild(el('div','kit-k','Ingredients'+(kPortion(r)>1?' for '+kMeals(kPortion(r)):'')));
  if(ings.length){ const ul=document.createElement('ul'); ul.className='kit-drop-ings'; ings.forEach(function(i){ ul.appendChild(el('li','',fmtIngredient(i))); }); panel.appendChild(ul); }
  else panel.appendChild(el('div','kit-card-meta','None yet.'));
  panel.appendChild(el('div','kit-k','Steps'));
  if(r.steps&&r.steps.length){ const ol=document.createElement('ol'); ol.className='kit-idea-steps'; r.steps.forEach(function(st){ ol.appendChild(el('li','',st)); }); panel.appendChild(ol); }
  else panel.appendChild(el('div','kit-card-meta','No steps yet.'));
  const btns=el('div','kit-card-btns');
  btns.appendChild(kPlanBtn(r)); btns.appendChild(kLikeBtn(r));
  if(more)more(btns);
  btns.appendChild(kPortionBox(r));
  panel.appendChild(btns);
  item.appendChild(panel);
  head.addEventListener('click',function(){
    const now=panel.hidden;
    panel.hidden=!now; item.classList.toggle('open',now); head.setAttribute('aria-expanded',String(now));
    if(now)kitchenUI.shown[r.id]=true; else delete kitchenUI.shown[r.id];
  });
  return item;
}
function kMadeBtn(r){
  const b=el('button','btn-accent','Made it');
  b.title='Take what it used out of the pantry';
  b.addEventListener('click',function(){
    const res=cookRecipe(state.kitchen,r.id,Date.now(),kPortion(r));
    kitchenUI.afterCook={name:r.name,ranOut:res.ranOut,unsure:res.unsure,before:res.before};
    delete kitchenUI.portions[r.id];
    kSave();
    voiceToast(r.name+': pantry updated'+(res.ranOut.length?'. Used up: '+res.ranOut.join(', '):''));
  });
  return b;
}
function kLastMade(r){
  const d=r.made.slice(-1)[0]; if(!d)return 'not made yet';
  const p=d.split('-').map(Number), days=Math.round((todayStart()-new Date(p[0],p[1]-1,p[2]))/864e5);
  return 'made '+(days<=0?'today':days===1?'yesterday':days+' days ago')+(r.made.length>1?' · '+r.made.length+' times':'');
}
// after "Made it": it can be undone, what ran out can go on the grocery list, and what had no amount can be marked out
function kDrawAfter(){
  const box=$('kitAfter'); box.innerHTML='';
  const a=kitchenUI.afterCook; if(!a)return;
  const still=a.unsure.filter(function(n){ return pantryFind(state.kitchen.items,n); });
  if(!a.before&&!a.ranOut.length&&!still.length){ kitchenUI.afterCook=null; return; }
  const card=el('div','kit-after');
  const head=el('div','kit-after-head'); head.appendChild(el('span','kit-k','After '+a.name));
  const x=iconBtn(I.x,'Close'); x.addEventListener('click',function(){ kitchenUI.afterCook=null; renderKitchen(); }); head.appendChild(x);
  card.appendChild(head);
  if(a.before){
    const row=el('div','kit-after-row'); row.appendChild(el('span',null,'What it used is out of the pantry.'));
    const undo=el('button','ghost','Undo'); undo.title='Put the pantry back the way it was';
    undo.addEventListener('click',function(){
      uncookRecipe(state.kitchen,a.before);
      kitchenUI.afterCook=null; kSave(); voiceToast('Put back the way it was');
    });
    row.appendChild(undo); card.appendChild(row);
  }
  if(a.ranOut.length){
    const row=el('div','kit-after-row'); row.appendChild(el('span',null,'Used up: '+a.ranOut.join(', ')));
    const g=el('button','ghost','Add to grocery list');
    g.addEventListener('click',function(){
      const n=kitchenToGroceries(a.ranOut.map(function(n){ return {name:n,qty:null,unit:''}; }));
      voiceToast(n<0?'No grocery list yet. Ask the Agent for groceries once.':'On your grocery list for the next order');
      if(n>=0){ a.ranOut=[]; renderKitchen(); }
    });
    row.appendChild(g); card.appendChild(row);
  }
  if(still.length){
    card.appendChild(el('div','kit-hint','No amount for these. Did any run out?'));
    still.forEach(function(n){
      const row=el('div','kit-after-row'); row.appendChild(el('span',null,n));
      const out=el('button','ghost','It ran out');
      out.addEventListener('click',function(){ const p=pantryFind(state.kitchen.items,n); if(p)kOut(p); a.unsure=a.unsure.filter(function(x){ return x!==n; }); });
      row.appendChild(out); card.appendChild(row);
    });
  }
  box.appendChild(card);
}
function kDrawMeals(){
  kDrawAfter();
  if(typeof kWeekDraw==='function'&&$('kitWeek'))kWeekDraw($('kitWeek'),{items:state.kitchen.items,recipes:state.kitchen.recipes,plan:kPlan(),
    aim:kitchenUI.aim,redraw:renderKitchen,toGroceries:kitchenToGroceries}); // kitchen-week.js
  kDrawIdeas();
  const box=$('kitMeals'); box.innerHTML='';
  if(!state.kitchen.recipes.length){ box.appendChild(kEmpty('No recipes yet. Add meals under Recipes and food under Pantry.')); return; }
  const all=suggestMeals(state.kitchen,kitchenUI.portions);
  const now=all.filter(function(s){ return !s.missing.length; }), close=all.filter(function(s){ return s.missing.length&&s.missing.length<=3; });
  const sec=function(title,list){
    const card=kBox(box,title,String(list.length));
    list.forEach(function(s){
      card.appendChild(kRecipeItem(s.recipe,s.missing.length?'Need '+s.missing.map(function(m){ return (m.need!=null?kFmtQty(m.need,m.unit)+' ':'')+m.name; }).join(', '):kLastMade(s.recipe),!s.missing.length));
    });
  };
  if(now.length)sec('Ready to make',now);
  if(close.length)sec('A few things short',close);
  if(!now.length&&!close.length)box.appendChild(kEmpty('Your recipes need more than you have. Plan one and its food goes on the shopping list.'));
}
