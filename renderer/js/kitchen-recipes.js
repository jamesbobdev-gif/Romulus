/* The Kitchen tab's Recipes and Shopping list views (kitchen.js renderKitchen calls kDrawRecipes and
   kDrawShop): the recipe form and list, and the shopping list with what he added himself and the buttons that
   send it to his grocery list or a to-do.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   It is page code (it draws), so nothing here is loaded by a test; what can be tested is in kitchen-food.js,
   kitchen-data.js, kitchen-meals.js and kitchen-shop.js. */
'use strict';

function kEditRecipe(r){
  kitchenUI.editing=r?r.id:null;
  $('kitRecName').value=r?r.name:''; $('kitRecIngs').value=r?r.ingredients.map(fmtIngredient).join('\n'):'';
  $('kitRecSteps').value=r&&r.steps?r.steps.join('\n'):'';
  $('kitRecSave').textContent=r?'Save changes':'Save recipe';
  kitchenUI.recForm=!!r; $('kitRecForm').hidden=!r; $('kitRecNew').hidden=!!r; // shut again after a save or Cancel
  if(r){ $('kitRecName').focus(); $('kitRecName').scrollIntoView({block:'nearest'}); }
}
function kSaveRecipe(){
  const name=$('kitRecName').value.trim();
  if(!name){ $('kitRecName').classList.add('bad'); $('kitRecName').focus(); return; }
  $('kitRecName').classList.remove('bad');
  const ings=$('kitRecIngs').value.split('\n').map(parseIngredient).filter(Boolean).slice(0,60);
  const now=Date.now();
  let r=kitchenUI.editing&&state.kitchen.recipes.find(function(x){ return x.id===kitchenUI.editing; });
  if(r)Object.assign(r,{name:name.slice(0,100),ingredients:ings,updatedAt:now});
  else{ r={id:uid(),name:name.slice(0,100),ingredients:ings,liked:false,planned:false,made:[],updatedAt:now}; state.kitchen.recipes.push(r); }
  const st=kSteps($('kitRecSteps').value);
  if(st.length)r.steps=st; else delete r.steps;
  delete kitchenUI.portions[r.id];
  kEditRecipe(null); kSave();
}
function kDrawRecipes(){
  document.querySelectorAll('#kitchenView .kit-chip').forEach(function(b){ const on=b.dataset.f===kitchenUI.recipeFilter; b.classList.toggle('on',on); b.setAttribute('aria-checked',String(on)); });
  const box=$('kitRecipes'); box.innerHTML='';
  // recipes saved from a meal idea before recipes kept steps: take them from that idea while it's still here
  const ideaMeals=state.kitchen.ideas&&state.kitchen.ideas.meals||[];
  let filled=false;
  state.kitchen.recipes.forEach(function(r){
    if(r.steps&&r.steps.length)return;
    const m=ideaMeals.find(function(x){ return x.name.toLowerCase()===r.name.toLowerCase()&&x.steps&&x.steps.length; });
    const st=m?kSteps(m.steps):[];
    if(st.length){ r.steps=st; r.updatedAt=Date.now(); filled=true; }
  });
  if(filled)persist();
  const find=kitchenUI.findRec.trim();
  const list=state.kitchen.recipes.filter(function(r){ return kitchenUI.recipeFilter!=='liked'||r.liked; })
    .filter(function(r){ return !find||kMatch(r.name+' '+r.ingredients.map(function(i){ return i.name; }).join(' '),find); })
    .sort(function(a,b){ return (b.liked-a.liked)||a.name.localeCompare(b.name); });
  if(!list.length){ box.appendChild(kEmpty(find?'No recipe matches that.':kitchenUI.recipeFilter==='liked'?'No liked recipes yet.':'No recipes yet. Add one with New recipe, or save a meal idea.')); return; }
  const card=kBox(box,null);
  list.forEach(function(r){
    const sub=[r.ingredients.map(function(i){ return i.name; }).join(', ')||'No ingredients yet',r.made.length?kLastMade(r):''].filter(Boolean).join(' · ');
    card.appendChild(kRecipeItem(r,sub,false,function(btns){
      const ed=el('button','kit-plan','Edit'); ed.type='button'; ed.addEventListener('click',function(){ kEditRecipe(r); }); btns.appendChild(ed);
      const del=el('button','kit-plan kit-del','Delete'); del.type='button'; del.addEventListener('click',function(){
        if(!confirm('Delete the recipe "'+r.name+'"?'))return;
        state.kitchen.recipes=state.kitchen.recipes.filter(function(x){ return x.id!==r.id; }); kTomb(r.id);
        if(kitchenUI.editing===r.id)kEditRecipe(null);
        kSave(); });
      btns.appendChild(del);
    }));
  });
}
function kDrawShop(){
  const box=$('kitShop'); box.innerHTML='';
  if(typeof kpDraw==='function')kpDraw('shop',$('kitPhotoShop'),box); // kitchen-photo.js: the photo button, and what it read
  const order=typeof groceryOrderBox==='function'?groceryOrderBox():null; // grocery-list.js: what's going out on the next grocery order
  if(order)box.appendChild(order);
  const plan=state.kitchen.recipes.filter(function(r){ return r.planned; });
  const list=shoppingList(state.kitchen);
  // dishes the Agent put on the grocery order ("two cranberry blueberry pies"): their items are tagged with the meal
  const gt=typeof groceryTask==='function'?groceryTask():null;
  const orderMeals=gt&&typeof groceryMeals==='function'?groceryMeals(gt.list).filter(function(m){
    return !plan.some(function(r){ return r.name.toLowerCase()===m.name.toLowerCase(); }); }):[];
  box.appendChild(el('div','kit-k kit-sec','Meals you’re buying for'));
  if(orderMeals.length){
    const chips=el('div','kit-chips');
    orderMeals.forEach(function(m){
      const c=el('span','kit-meal',m.name);
      c.title='On the next grocery order: '+m.items.join(', ');
      const x=iconBtn(I.x,'Take '+m.name+' off the plan (its '+m.items.length+' item'+(m.items.length===1?'':'s')+' come off the grocery list)');
      x.addEventListener('click',function(){
        if(!confirm('Take '+m.name+' off the plan? Its '+m.items.length+' item'+(m.items.length===1?'':'s')+' come off the grocery list.'))return;
        const left=normList(gt.list).filter(function(y){ return !(y.for&&y.for.toLowerCase()===m.name.toLowerCase()&&m.items.indexOf(y.name)!==-1); });
        gt.list=left.length?left:null; touch();
      });
      c.appendChild(x); chips.appendChild(c);
    });
    box.appendChild(chips);
  }
  if(!plan.length&&!orderMeals.length){
    box.appendChild(kEmpty('No meals planned.'));
    const liked=state.kitchen.recipes.filter(function(r){ return r.liked; });
    if(liked.length){
      const b=el('button','ghost',liked.length===1?'Plan your liked meal':'Plan all '+liked.length+' liked meals');
      b.addEventListener('click',function(){ const now=Date.now(); liked.forEach(function(r){ r.planned=true; r.updatedAt=now; }); kSave(); });
      box.appendChild(b);
    }
  } else if(plan.length){
    const chips=el('div','kit-chips');
    plan.forEach(function(r){
      const c=el('span','kit-meal'+(r.liked?' liked':''),r.name);
      const x=iconBtn(I.x,'Take '+r.name+' off the plan'); x.addEventListener('click',function(){ r.planned=false; r.updatedAt=Date.now(); kSave(); });
      c.appendChild(x); chips.appendChild(c);
    });
    box.appendChild(chips);
  }
  // nothing extra to buy and the next grocery order is right above: no empty To buy section under it
  if(!list.length&&order)return;
  if(!list.length){ box.appendChild(el('div','kit-k kit-sec','To buy')); box.appendChild(kEmpty(plan.length?'You have everything these meals need.':'Nothing yet.')); return; }
  const rows=kBox(box,'To buy',String(list.length));
  list.forEach(function(e){
    const row=el('div','kit-row');
    row.appendChild(el('span','kit-row-qty',e.qty!=null?kFmtQty(e.qty,e.unit):''));
    row.appendChild(el('span','kit-row-name',e.name));
    if(e.for.length)row.appendChild(el('span','kit-row-for','for '+e.for.join(', ')+(e.id?', and you added it':'')));
    // every row has an x: a meal's food means "I already have this" (it goes in the pantry), his own just comes off
    const x=iconBtn(I.x,e.for.length?'I already have '+e.name+' (adds it to the Pantry)':'Take '+e.name+' off the list');
    x.title=e.for.length?'I have this: moves it to your Pantry':'Take it off the list';
    x.addEventListener('click',function(){
      const how=shopRowGone(state.kitchen,e,Date.now(),uid);
      kSave();
      if(how==='pantry')voiceToast(e.name.charAt(0).toUpperCase()+e.name.slice(1)+' is in your Pantry now, so it’s off the list');
    });
    row.appendChild(x);
    rows.appendChild(row);
  });
  const btns=el('div','kit-card-btns kit-shop-btns');
  const g=el('button','btn-accent','Add to grocery order');
  g.title='Add to the next grocery order';
  g.addEventListener('click',function(){
    const n=kitchenToGroceries(list);
    voiceToast(n<0?'No grocery list yet. Ask the Agent for groceries once, or use Make a to-do.':n+' item'+(n===1?'':'s')+' on your grocery list for the next order');
  });
  const td=el('button','ghost','Make a to-do');
  td.title='A to-do to shop from yourself';
  td.addEventListener('click',function(){ kitchenToTodo(list,plan.map(function(r){ return r.name; })); voiceToast('Shopping list added to To do'); });
  btns.appendChild(g); btns.appendChild(td);
  // to the people on his group plan (family.js): the shared Groceries list, or one person as a to-do
  if(typeof famSendListBox==='function'&&typeof famOn==='function'&&famOn()){
    const sg=el('button','ghost','Send to the group');
    sg.title='Add to the group’s Groceries list, or send as a to-do';
    sg.addEventListener('click',function(){
      const lines=list.map(function(e){ return e.name.charAt(0).toUpperCase()+e.name.slice(1)+(e.qty!=null?', '+kFmtQty(e.qty,e.unit):''); });
      const meals=plan.map(function(r){ return r.name; });
      const sb=famSendListBox(lines,'Shopping list'+(meals.length?' for '+meals.slice(0,3).join(', ')+(meals.length>3?' and more':''):''),function(){ sg.hidden=false; });
      if(!sb)return;
      sg.hidden=true; btns.after(sb);
    });
    btns.appendChild(sg);
  }
  box.appendChild(btns);
}
