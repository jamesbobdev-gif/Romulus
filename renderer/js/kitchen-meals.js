/* The Kitchen tab's meals against the pantry (kitchen.js draws the tab): whether he has an ingredient, which
   recipes and meal ideas he can make now, "Made it" (cookRecipe takes the ingredients out, uncookRecipe puts them
   back), and the to-do that asks him whether he has a few foods before a meal goes ahead.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   No DOM in it, so test/kitchen.test.js can load it in Node. */
'use strict';

// On the page the kitchen files loaded before this one are already globals. In Node (the tests) nothing is
// shared between files, so this puts what they export in reach of the code below.
if(typeof module!=='undefined'&&module.exports)Object.assign(globalThis,require('./kitchen-food.js'),require('./kitchen-data.js'));

/* ── what he has ── */
// the item with exactly that name first; a looser match ("milk" → "Almond milk") only when there is none
const pantryFind=function(items,name){
  const key=foodKey(name);
  return items.find(function(i){ return foodKey(i.name)===key; })||items.find(function(i){ return sameFood(i.name,name); })||null;
};
// one ingredient against the pantry → {have, need?, unit?}. An amount he never put in counts as enough.
function ingredientStatus(items,ing){
  if(isStaple(ing.name))return {have:true};
  const p=pantryFind(items,ing.name);
  if(!p)return {have:false,need:ing.qty,unit:ing.unit};
  if(p.qty==null||ing.qty==null)return {have:true};
  const avail=kConvert(p.qty,p.unit,ing.unit);
  if(avail==null||avail+1e-9>=ing.qty)return {have:true};
  return {have:false,need:kRound(ing.qty-avail),unit:ing.unit};
}
// the AI's meal ideas cut to the ones he can make with what's in the pantry (salt, pepper and water aside)
function kIdeasCanMake(items,meals){
  return (meals||[]).filter(function(m){
    return m&&(m.ingredients||[]).map(parseIngredient).filter(Boolean).every(function(i){ return ingredientStatus(items,i).have; });
  });
}
// an idea stays on the Meals view while he can make it, or once he's changed it (it then says what he'd need)
function kIdeaShown(items,m){ return !!m&&(m.changed===true||kIdeasCanMake(items,[m]).length>0); }
/* A follow-up answer on one idea ({reply, meal|null}) → the ideas with his question and the reply on that idea,
   and the meal rewritten when he asked for a change. Same ideas back when that idea is gone. */
function kIdeaFollowed(ideas,name,said,out,now){
  if(!ideas||!out)return ideas;
  const low=String(name||'').toLowerCase();
  let hit=false;
  const meals=ideas.meals.map(function(m){
    if(hit||m.name.toLowerCase()!==low)return m;
    hit=true;
    const n=Object.assign({},m,out.meal?{name:out.meal.name||m.name,why:out.meal.why,ingredients:out.meal.ingredients,steps:out.meal.steps,changed:true}:{});
    n.talk=(m.talk||[]).concat([{q:String(said).slice(0,300),a:String(out.reply||'').slice(0,1200)}]).slice(-8);
    return n;
  });
  return hit?Object.assign({},ideas,{at:now||Date.now(),meals:meals}):ideas;
}
// new ideas in: the ones he's been talking about stay at the top (up to 3), the rest are the new ones
function kKeepTalked(old,fresh){
  const kept=(old&&old.meals||[]).filter(function(m){ return m.talk&&m.talk.length; }).slice(0,3);
  const names=kept.map(function(m){ return m.name.toLowerCase(); });
  return kept.concat((fresh||[]).filter(function(m){ return names.indexOf(m.name.toLowerCase())<0; })).slice(0,8);
}
/* every recipe with what's missing for it: the ones he can make now first, liked before the rest,
   then the one he made longest ago → [{recipe, missing:[{name, need, unit}]}].
   portions: {recipe id: servings he means to make}, for the ones he's making more or less of than written */
function suggestMeals(k,portions){
  return k.recipes.filter(function(r){ return r.ingredients.length; }).map(function(r){
    const missing=[], want=portions&&portions[r.id];
    kScale(r.ingredients,want>0?want/(r.servings||1):1).forEach(function(i){ const s=ingredientStatus(k.items,i); if(!s.have)missing.push({name:i.name,need:s.need,unit:s.unit}); });
    return {recipe:r,missing:missing};
  }).sort(function(a,b){
    return a.missing.length-b.missing.length||(b.recipe.liked-a.recipe.liked)||
      String(a.recipe.made.slice(-1)[0]||'').localeCompare(String(b.recipe.made.slice(-1)[0]||''))||a.recipe.name.localeCompare(b.recipe.name);
  });
}
/* He made it: take what it used out of the pantry. Something with no amount (or one that can't be compared)
   stays, and is listed so he can say whether it ran out → {used, ranOut, unsure, missing} (names), and before:
   what it changed as it was, for uncookRecipe. servings: how many he made, when not what the recipe is written for */
function cookRecipe(k,recipeId,now,servings){
  now=now||Date.now();
  const r=k.recipes.find(function(x){ return x.id===recipeId; });
  if(!r)return {used:[],ranOut:[],unsure:[],missing:[]};
  const was=k.items.map(function(i){ return Object.assign({},i); });
  const out=usePantry(k,kScale(r.ingredients,servings>0?servings/(r.servings||1):1),now);
  out.before={recipeId:r.id,made:r.made.slice(),planned:r.planned,items:was.filter(function(b){
    const a=k.items.find(function(x){ return x.id===b.id; }); return !a||a.qty!==b.qty; })};
  const day=(typeof dayKey==='function'?dayKey:require('./util').dayKey)(now);
  r.made=r.made.concat([day]).slice(-30); r.planned=false; r.updatedAt=now;
  return out;
}
/* Undo a "Made it" (cookRecipe's before): the food it took goes back as it was, newer than the deletes so a
   sync keeps it, and the recipe isn't marked made. Anything else he changed since stays. */
function uncookRecipe(k,before,now){
  if(!before)return;
  now=now||Date.now();
  const ids={};
  before.items.forEach(function(i){ ids[i.id]=true; });
  k.items=k.items.filter(function(i){ return !ids[i.id]; }).concat(before.items.map(function(i){ return Object.assign({},i,{updatedAt:now}); }));
  const r=k.recipes.find(function(x){ return x.id===before.recipeId; });
  if(r){ r.made=before.made.slice(); r.planned=before.planned; r.updatedAt=now; }
}
/* Take these ingredients ({name, qty, unit, sure?}) out of the pantry. One with no amount, an amount that can't
   be compared, or sure:false (a meal photo's guess) stays, and is listed → {used, ranOut, unsure, missing} (names) */
function usePantry(k,ings,now){
  now=now||Date.now();
  const out={used:[],ranOut:[],unsure:[],missing:[]};
  (ings||[]).forEach(function(i){
    if(!i||isStaple(i.name))return;
    const p=pantryFind(k.items,i.name);
    if(!p){ out.missing.push(i.name); return; }
    const use=i.sure===false||i.qty==null||p.qty==null?null:kConvert(i.qty,i.unit,p.unit);
    if(use==null){ if(out.unsure.indexOf(p.name)===-1)out.unsure.push(p.name); return; }
    p.qty=kRound(p.qty-use); p.updatedAt=now;
    if(p.qty<=0.001){
      k.items=k.items.filter(function(x){ return x!==p; });
      k.tombstones.push({id:p.id,deletedAt:now});
      out.ranOut.push(p.name);
    } else out.used.push(p.name);
  });
  return out;
}
/* A meal photo's guesses: a short to-do that asks about them. Each subtask is "<food> is used up"; checking one
   (here or on his phone) takes it out of the pantry (pantryAnswers). The subtask id carries the pantry item's id. */
const KITCHEN_ASK='kask_';
function pantryAskTodo(k,names,meal,newId){
  const subs=[];
  (names||[]).forEach(function(n){
    const p=pantryFind(k.items,n); if(!p)return;
    subs.push({id:KITCHEN_ASK+p.id+'_'+newId(),title:p.name.charAt(0).toUpperCase()+p.name.slice(1)+' is used up',done:false,due:null});
  });
  if(!subs.length)return null;
  return {id:newId(),title:'Pantry: after '+(meal||'that meal')+', check anything that ran out',done:false,due:null,dueTime:null,tag:null,ws:'personal',
    pin:null,googleEventId:null,created:Date.now(),subs:subs};
}
// checked "is used up" subtasks → those foods out of the pantry → [{id, name}] taken out (each once: the item's gone after)
function pantryAnswers(k,tasks,now){
  now=now||Date.now();
  const out=[];
  (tasks||[]).forEach(function(t){
    (t&&Array.isArray(t.subs)?t.subs:[]).forEach(function(s){
      if(!s||!s.done||String(s.id||'').indexOf(KITCHEN_ASK)!==0)return;
      const pid=String(s.id).slice(KITCHEN_ASK.length).replace(/_[^_]*$/,'');
      const p=k.items.find(function(x){ return x.id===pid; }); if(!p)return;
      k.items=k.items.filter(function(x){ return x!==p; });
      k.tombstones.push({id:p.id,deletedAt:now});
      out.push({id:p.id,name:p.name});
    });
  });
  return out;
}
/* the photo ask this computer should read now (not its own, not one another computer took in the last 5 minutes) */
function askToServe(k,me,now){
  return (k.asks||[]).find(function(a){
    return a.from!==me&&(a.state==='waiting'||(a.state==='reading'&&a.reader!==me&&now-a.readAt>5*60000));
  })||null;
}
// applied asks a day old, and ones nobody read in 3 days, out of the doc → how many
function pruneAsks(k,now){
  const old=(k.asks||[]).filter(function(a){ return (a.state==='applied'&&now-a.updatedAt>864e5)||now-a.at>3*864e5; });
  old.forEach(function(a){ k.tombstones.push({id:a.id,deletedAt:now}); });
  k.asks=(k.asks||[]).filter(function(a){ return old.indexOf(a)<0; });
  return old.length;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={ingredientStatus:ingredientStatus,kIdeasCanMake:kIdeasCanMake,kIdeaShown:kIdeaShown,kIdeaFollowed:kIdeaFollowed,kKeepTalked:kKeepTalked,suggestMeals:suggestMeals,cookRecipe:cookRecipe,usePantry:usePantry,pantryAskTodo:pantryAskTodo,pantryAnswers:pantryAnswers,askToServe:askToServe,pruneAsks:pruneAsks,uncookRecipe:uncookRecipe,pantryFind:pantryFind};
}
