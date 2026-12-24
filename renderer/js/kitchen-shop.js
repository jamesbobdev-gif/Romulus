/* The Kitchen tab's shopping list and what comes in and goes out of the pantry (kitchen.js draws the tab): what
   the planned meals still need, what he added himself, a recipe the Agent saved, what a grocery order bought
   (stockPantry, with a size in the name moved into the amount), and what ran out.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   No DOM in it, so test/kitchen.test.js can load it in Node. */
'use strict';

// On the page the kitchen files loaded before this one are already globals. In Node (the tests) nothing is
// shared between files, so this puts what they export in reach of the code below.
if(typeof module!=='undefined'&&module.exports)Object.assign(globalThis,require('./kitchen-food.js'),require('./kitchen-data.js'),require('./kitchen-meals.js'));

/* The shopping list for the meals on his plan: everything they need, added up across meals, less what's
   in the pantry → [{name, qty|null, unit, for:[recipe names]}] */
function shoppingList(k){
  const need=[];
  k.recipes.filter(function(r){ return r.planned; }).forEach(function(r){
    r.ingredients.forEach(function(i){
      if(isStaple(i.name))return;
      let e=need.find(function(x){ return sameFood(x.name,i.name); });
      if(!e){ e={name:i.name,qty:i.qty,unit:i.unit,for:[]}; need.push(e); }
      else if(i.qty!=null){
        const add=e.qty==null?null:kConvert(i.qty,i.unit,e.unit);
        if(e.qty==null){ e.qty=i.qty; e.unit=i.unit; }
        else if(add!=null)e.qty=kRound(e.qty+add);
      }
      if(e.for.indexOf(r.name)===-1)e.for.push(r.name);
    });
  });
  const out=[];
  // what he added himself: on the list whatever the pantry says, and folded into a meal's line for the same food
  (k.extra||[]).forEach(function(x){
    const e=need.find(function(n){ return sameFood(n.name,x.name); });
    if(!e){ out.push({name:x.name,qty:x.qty,unit:x.unit,for:[],id:x.id}); return; }
    e.id=x.id; e.mine=true;
    if(x.qty!=null){ const add=e.qty==null?null:kConvert(x.qty,x.unit,e.unit); if(e.qty==null){ e.qty=x.qty; e.unit=x.unit; } else if(add!=null)e.qty=kRound(e.qty+add); }
  });
  need.forEach(function(e){
    if(e.mine){ const c=Object.assign({},e); delete c.mine; out.push(c); return; }
    const p=pantryFind(k.items,e.name);
    if(!p){ out.push(e); return; }
    if(p.qty==null||e.qty==null)return; // he has some: count it as enough
    const avail=kConvert(p.qty,p.unit,e.unit);
    if(avail==null||avail+1e-9>=e.qty)return;
    out.push(Object.assign({},e,{qty:kRound(e.qty-avail)}));
  });
  return out.sort(function(a,b){ return a.name.localeCompare(b.name); });
}
/* What one recipe needs that the pantry doesn't have (the same rules as the shopping list, for this meal alone):
   what goes on his grocery list when he plans it → [{name, qty|null, unit, for:[recipe name]}] */
function planNeeds(k,r){
  if(!r)return [];
  return shoppingList({recipes:[Object.assign({},r,{planned:true})],items:k.items||[],extra:[]});
}
/* "milk; 2 lb apples" typed (or ticked from a photo) onto the shopping list → the names added. The same food
   again adds to its amount rather than making a second line. */
function addToShop(k,lines,now,newId){
  now=now||Date.now();
  if(!Array.isArray(k.extra))k.extra=[];
  const added=[];
  (Array.isArray(lines)?lines:[]).forEach(function(line){
    const i=parseIngredient(String(line||'')); if(!i)return;
    const x=k.extra.find(function(e){ return sameFood(e.name,i.name); });
    if(!x){ k.extra.push({id:newId(),name:i.name.slice(0,80),qty:i.qty,unit:i.unit,updatedAt:now}); added.push(i.name); return; }
    const more=i.qty==null||x.qty==null?null:kConvert(i.qty,i.unit,x.unit);
    if(more!=null)x.qty=kRound(x.qty+more); else if(i.qty!=null&&x.qty==null){ x.qty=i.qty; x.unit=i.unit; }
    x.updatedAt=now; added.push(x.name);
  });
  return added;
}
/* A dish the Agent put on the grocery list (agent/grocery.js cleanRecipe: {name, ingredients, steps}) becomes a
   recipe, so it's under Recipes to make again. → the new recipe, or null when it's no recipe or one by that
   name is already here (his own stays as he wrote it). */
function saveAgentRecipe(k,rec,now,newId){
  if(!rec||typeof rec!=='object')return null;
  const name=String(rec.name||'').replace(/\s+/g,' ').trim().slice(0,100);
  const ings=(Array.isArray(rec.ingredients)?rec.ingredients:[]).map(function(l){ return parseIngredient(String(l||'')); }).filter(Boolean).slice(0,60);
  if(!name||!ings.length)return null;
  if(!Array.isArray(k.recipes))k.recipes=[];
  if(k.recipes.some(function(r){ return r.name.toLowerCase()===name.toLowerCase(); }))return null;
  const nr={id:newId(),name:name,ingredients:ings,liked:false,planned:false,made:[],updatedAt:now||Date.now()};
  const st=kSteps(rec.steps); if(st.length)nr.steps=st;
  k.recipes.push(nr);
  return nr;
}
// off the shopping list (bought, or he took it off) → how many went
function dropFromShop(k,names,now){
  now=now||Date.now();
  const gone=(k.extra||[]).filter(function(x){ return names.some(function(n){ return sameFood(x.name,String(n||'').split(',')[0]); }); });
  gone.forEach(function(x){ k.tombstones.push({id:x.id,deletedAt:now}); });
  k.extra=(k.extra||[]).filter(function(x){ return gone.indexOf(x)<0; });
  return gone.length;
}
/* The x on a shopping list row ({name, qty, unit, for, id?} from shoppingList). Food a meal needs: he already
   has it, so the pantry gets it (enough to cover the row, or "some" when the amounts can't be added) and the
   list stops asking for it. Something he only added himself just comes off. → 'pantry' or 'dropped' */
function shopRowGone(k,e,now,newId){
  now=now||Date.now();
  if(e.id)dropFromShop(k,[e.name],now);
  if(!e.for||!e.for.length)return 'dropped';
  const p=pantryFind(k.items,e.name);
  if(!p){ k.items.push({id:newId(),name:String(e.name).slice(0,80),qty:null,unit:'',updatedAt:now}); return 'pantry'; }
  const more=p.qty==null||e.qty==null?null:kConvert(e.qty,e.unit,p.unit);
  p.qty=more==null?null:kRound(p.qty+more); p.updatedAt=now;
  return 'pantry';
}
/* A store's name for a product, with its size → {base, qty|null, unit}. The size is after a comma
   ("Rice, 20 lb") or in brackets at the end, the way Instacart writes it ("Bananas (10.2 lb)", "Kiwi (1 each)").
   "93% lean" and "frozen" aren't sizes. */
function kSizeText(t){
  t=String(t||'').trim();
  if(!/^[\d.½¼¾⅓⅔⅛]/.test(t)||/^[\d.\s\/]+%/.test(t))return null;
  const i=parseIngredient(t+' x'); // the x stands in for the name
  return i&&i.qty!=null?{qty:i.qty,unit:i.unit}:null;
}
function kSized(name){
  let s=String(name||'').trim(), size=null;
  const par=/\(([^()]*)\)\s*$/.exec(s);
  if(par&&kSizeText(par[1])){ size=kSizeText(par[1]); s=s.slice(0,par.index).trim(); }
  const parts=s.split(',');
  for(let i=parts.length-1;i>0&&!size;i--)size=kSizeText(parts[i]);
  return {base:parts[0].trim(),qty:size?size.qty:null,unit:size?size.unit:''};
}
/* Pantry items that went in with the size still in their name ("Bananas (10.2 lb)", from before sizes in
   brackets were read): the name loses it and the amount gets it. One that was counted ("2" of a 16 oz pack)
   becomes that many times the size. → how many changed */
function kFixSized(k,now){
  let n=0;
  (k&&Array.isArray(k.items)?k.items:[]).forEach(function(p){
    if(!/\([^()]*\)\s*$/.test(p.name)||(p.qty!=null&&p.unit))return;
    const s=kSized(p.name);
    if(s.qty==null||!s.base)return;
    p.name=s.base.slice(0,80); p.qty=kRound(s.qty*(p.qty!=null?p.qty:1)); p.unit=s.unit; p.updatedAt=now||Date.now(); n++;
  });
  return n;
}
/* Groceries the Agent bought ("Rice, 20 lb", "Bananas (10.2 lb)", "Eggs", or {name, image} from a placed order)
   go into the pantry. A known size adds to what's there; with no size the amount isn't known any more, so it's just
   "some". The order's product picture comes along (and fills in one the pantry item didn't have). → the names added */
function stockPantry(k,names,now,newId){
  now=now||Date.now();
  const added=[];
  (Array.isArray(names)?names:[]).forEach(function(e){
    const n=e&&typeof e==='object'?e.name:e, pic=e&&typeof e==='object'&&kPic(e.image)?String(e.image).slice(0,600):null;
    const size=kSized(n), base=size.base;
    if(!base)return;
    const qty=size.qty, unit=size.unit;
    const p=pantryFind(k.items,base);
    if(!p){ const it={id:newId(),name:base.slice(0,80),qty:qty,unit:unit,updatedAt:now}; if(pic)it.image=pic; k.items.push(it); added.push(base); return; }
    const more=qty==null||p.qty==null?null:kConvert(qty,unit,p.unit);
    p.qty=more==null?null:kRound(p.qty+more); p.updatedAt=now; added.push(p.name);
    if(pic&&!p.image)p.image=pic;
  });
  return added;
}
/* "We're out of eggs" (grocery-list.js addToGroceries): that food leaves the pantry. A pantry item with
   exactly that name goes; only when there's none does a looser match go ("eggs" → "Large eggs"), so
   "out of milk" doesn't also take the almond milk. → the pantry names taken out */
function pantryRanOut(k,names,now){
  now=now||Date.now();
  const gone=[];
  (Array.isArray(names)?names:[]).forEach(function(n){
    if(!foodKey(n))return;
    const exact=k.items.filter(function(p){ return foodKey(p.name)===foodKey(n); });
    const hits=exact.length?exact:k.items.filter(function(p){ return sameFood(p.name,n); });
    hits.forEach(function(p){ k.tombstones.push({id:p.id,deletedAt:now}); gone.push(p.name); });
    k.items=k.items.filter(function(p){ return hits.indexOf(p)===-1; });
  });
  return gone;
}

// food just put in the pantry isn't "ran out" on his grocery list (items {name, out}) any more → how many it cleared
function kBackIn(list,names){
  let n=0;
  (list||[]).forEach(function(x){
    if(x.out&&(names||[]).some(function(f){ return sameFood(String(x.name).split(',')[0],f); })){ x.out=false; n++; }
  });
  return n;
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={kBackIn:kBackIn,shoppingList:shoppingList,planNeeds:planNeeds,addToShop:addToShop,dropFromShop:dropFromShop,shopRowGone:shopRowGone,stockPantry:stockPantry,pantryRanOut:pantryRanOut,kSized:kSized,kFixSized:kFixSized,saveAgentRecipe:saveAgentRecipe};
}
