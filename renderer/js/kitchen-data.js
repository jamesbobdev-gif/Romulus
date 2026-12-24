/* The Kitchen tab's data (kitchen.js draws the tab): the shape of a pantry item, a recipe, the meal ideas and a
   phone's ask, cleaning up whatever was stored or synced (normKitchen), and merging two devices' copies
   (mergeKitchenDocs). Also where a food is kept (fridge, freezer, cupboard) and the small helpers on amounts.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   No DOM in it, so test/kitchen.test.js can load it in Node.

   state.kitchen = {items, recipes, asks, ideas, extra, tombstones}
     extra:  what he put on the shopping list himself, shaped like an item
     item:   {id, name, qty (number, or null = "some, amount not known"), unit, where? (fridge, freezer or cupboard), updatedAt}
     recipe: {id, name, ingredients:[{name, qty|null, unit}], servings? (how many meals the ingredients make, when more than 1),
              steps? ([how to make it, one line each]), liked, planned, made:['YYYY-MM-DD'], updatedAt}
     ideas:  the last meals his AIs suggested {at, via, aim, meals}, or null: kept so they're still there after a
             restart, and synced so the phone shows them too
   It syncs through its own row next to the personal list (syncKey+':kitchen'), merged like the Hours log:
   per id the newer updatedAt wins, a tombstone beats older copies. */
'use strict';

// On the page the kitchen files loaded before this one are already globals. In Node (the tests) nothing is
// shared between files, so this puts what they export in reach of the code below.
if(typeof module!=='undefined'&&module.exports)Object.assign(globalThis,require('./kitchen-food.js'));

/* ── the data ── */
function kItem(x){
  if(!x||!x.id||!String(x.name||'').trim())return null;
  const q=x.qty==null||x.qty===''?null:Number(x.qty);
  const it={id:String(x.id),name:String(x.name).trim().slice(0,80),qty:q!=null&&isFinite(q)&&q>0?kRound(q):null,unit:kUnit(x.unit)||'',updatedAt:x.updatedAt||0};
  if(kPic(x.image))it.image=String(x.image).slice(0,600); // the product picture from the order it came on, or one he took
  if(it.image&&x.picOwn)it.picOwn=true; // he took it himself (kTakePic): nothing replaces it
  if(KITCHEN_PLACES.indexOf(x.where)>=0)it.where=x.where; // where he said it's kept; without one the name decides (kPlaceOf)
  return it;
}
/* where food is kept. He can say per item; until he does it's a guess from the name, so a pantry filled by
   grocery orders is grouped without him sorting it. */
const KITCHEN_PLACES=['fridge','freezer','cupboard'];
const KITCHEN_PLACE_NAMES={fridge:'Fridge',freezer:'Freezer',cupboard:'Cupboard'};
const K_SHELF=/\b(peanut butter|almond butter|nut butter|canned|can|soup|broth|stock|powder|powdered|dried|dry|evaporated|condensed|coconut milk|cracker|chip|cereal|sauce|oil|jerky)\b/;
const K_FREEZER=/\b(frozen|ice cream|popsicle|sorbet|gelato)\b/;
const K_FRIDGE=/\b(milk|egg|butter|margarine|cheese|yogurt|yoghurt|cream|creamer|chicken|beef|pork|turkey|bacon|sausage|ham|steak|fish|salmon|tilapia|shrimp|tofu|lettuce|spinach|kale|salad|carrot|celery|cucumber|broccoli|cauliflower|zucchini|mushroom|berry|strawberry|blueberry|raspberry|grape|juice|hummus|mayo|mayonnaise|deli|hot dog|lunch meat|leftover)\b/;
function kPlaceOf(item){
  if(item&&KITCHEN_PLACES.indexOf(item.where)>=0)return item.where;
  const n=foodKey(item&&item.name);
  if(K_FREEZER.test(n))return 'freezer';
  if(K_SHELF.test(n)||isStaple(n))return 'cupboard';
  return K_FRIDGE.test(n)?'fridge':'cupboard';
}
/* the − and + beside an amount: one step down or up → the new amount (0 = none left). The step fits the size:
   a count goes by ones, 2 lb by halves, 500 g by fifties. Food with no amount starts at 1. */
function kNudge(qty,unit,dir){
  if(qty==null)return dir>0?1:null;
  const base=KITCHEN_BASE[unit||''], at=dir>0?qty:qty-1e-9;
  const step=!unit||!base||base[0]==='n'?1:at<5?0.5:at<20?1:at<100?5:at<1000?50:100;
  const n=kRound(qty+dir*step);
  return n>0.001?n:0;
}
// every word he typed is somewhere in the text ("chick ri" finds "Chicken and rice")
function kMatch(text,q){
  const t=String(text||'').toLowerCase();
  return String(q||'').toLowerCase().split(/\s+/).filter(Boolean).every(function(w){ return t.indexOf(w)>=0; });
}
// a recipe's ingredients for f times what it's written for
function kScale(ings,f){
  if(!(f>0)||f===1)return ings;
  return ings.map(function(i){ return i.qty==null?i:Object.assign({},i,{qty:kRound(i.qty*f)}); });
}
function kPic(s){ return !!s&&/^https:\/\//i.test(String(s)); }
// a recipe's steps: lines (or one block of text) → [step], numbering like "1." or "Step 2:" taken off
function kSteps(a){
  if(typeof a==='string')a=a.split('\n');
  return (Array.isArray(a)?a:[]).map(function(s){ return String(s==null?'':s).replace(/^\s*(?:step\s*)?\d+\s*[.):-]\s*/i,'').trim().slice(0,300); })
    .filter(Boolean).slice(0,30);
}
function kRecipe(x){
  if(!x||!x.id||!String(x.name||'').trim())return null;
  const ings=(Array.isArray(x.ingredients)?x.ingredients:[]).map(function(i){
    if(typeof i==='string')return parseIngredient(i);
    if(!i||!String(i.name||'').trim())return null;
    const q=i.qty==null?null:Number(i.qty);
    return {name:String(i.name).trim().slice(0,80),qty:q!=null&&isFinite(q)&&q>0?kRound(q):null,unit:kUnit(i.unit)||''};
  }).filter(Boolean).slice(0,60);
  const made=(Array.isArray(x.made)?x.made:[]).filter(function(d){ return /^\d{4}-\d{2}-\d{2}$/.test(d); }).slice(-30);
  const r={id:String(x.id),name:String(x.name).trim().slice(0,100),ingredients:ings,liked:!!x.liked,planned:!!x.planned,made:made,updatedAt:x.updatedAt||0};
  const sv=Math.round(Number(x.servings));
  if(sv>1&&sv<100)r.servings=sv; // how many the ingredients make; 1 when it doesn't say
  const st=kSteps(x.steps);
  if(st.length)r.steps=st;
  return r;
}
// the meals his AIs suggested last (agent/meal-ideas.js parse) → {at, via, aim, meals}, or null
function kIdeas(x){
  if(!x||typeof x!=='object'||!Array.isArray(x.meals))return null;
  const s=function(v,n){ return String(v==null?'':v).trim().slice(0,n); };
  const lines=function(a,each,max){ return (Array.isArray(a)?a:[]).map(function(v){ return s(v,each); }).filter(Boolean).slice(0,max); };
  const meals=x.meals.map(function(m){
    if(!m||typeof m!=='object')return null;
    const o={name:s(m.name,80),why:s(m.why,160),ingredients:lines(m.ingredients,80,25),steps:lines(m.steps,240,10)};
    const talk=(Array.isArray(m.talk)?m.talk:[]).filter(function(t){ return t&&s(t.q,300); }).map(function(t){ return {q:s(t.q,300),a:s(t.a,1200)}; }).slice(-8);
    if(talk.length)o.talk=talk;
    if(m.changed===true)o.changed=true; // he asked for a change: kept even if it now needs something he doesn't have
    return o;
  }).filter(function(m){ return m&&m.name&&m.ingredients.length; }).slice(0,8);
  return meals.length?{at:Number(x.at)||0,via:s(x.via,60),aim:s(x.aim,300),meals:meals}:null;
}
/* A phone's pantry photo waiting for a computer to read it (kitchen-photo.js): the phone uploads the picture and
   adds one of these (or, for a meal he typed, just his words in said, no picture); a computer with AI connections (or Lupa) reads it and writes the result back; the phone
   that asked (from) uses the result and marks it applied.
   mode 'ideas' is the phone asking for meal ideas (said = what to aim for, which may be nothing): the computer
   that answers puts them in ideas, where every device sees them, and marks the ask applied itself. With meal set
   (an idea's name) it's a follow-up on that idea instead: said is his question, and the answer goes on the idea. */
const KITCHEN_ASK_STATES=['waiting','reading','failed','done','applied'];
function kAsk(x){
  const ideas=!!x&&x.mode==='ideas';
  const said=x&&(x.mode==='meal'||ideas)&&typeof x.said==='string'?x.said.trim().slice(0,300):'';
  if(!x||!x.id||(x.mode!=='food'&&x.mode!=='meal'&&x.mode!=='shop'&&!ideas)||(!ideas&&!said&&!kPic(x.url)))return null;
  const a={id:String(x.id),mode:x.mode,url:said||ideas?'':String(x.url).slice(0,600),said:said,from:String(x.from||'').slice(0,80),at:Number(x.at)||0,updatedAt:Number(x.updatedAt)||0,
    state:KITCHEN_ASK_STATES.indexOf(x.state)>=0?x.state:'waiting',reader:String(x.reader||'').slice(0,60),readAt:Number(x.readAt)||0,why:String(x.why||'').slice(0,200)};
  if(ideas&&typeof x.meal==='string'&&x.meal.trim())a.meal=x.meal.trim().slice(0,80); // a follow-up on that idea: said is his question
  if(x.result&&typeof x.result==='object'&&JSON.stringify(x.result).length<20000)a.result=x.result;
  return a;
}
function normKitchen(raw){
  const r=raw||{};
  return {
    items:(Array.isArray(r.items)?r.items:[]).map(kItem).filter(Boolean).slice(0,500),
    recipes:(Array.isArray(r.recipes)?r.recipes:[]).map(kRecipe).filter(Boolean).slice(0,500),
    asks:(Array.isArray(r.asks)?r.asks:[]).map(kAsk).filter(Boolean).slice(-20),
    ideas:kIdeas(r.ideas),
    extra:(Array.isArray(r.extra)?r.extra:[]).map(kItem).filter(Boolean).slice(0,200), // things he put on the shopping list himself, not for a meal
    tombstones:(Array.isArray(r.tombstones)?r.tombstones:[]).filter(function(t){ return t&&t.id; })
  };
}
function kitchenDoc(k){ return {v:1,items:k.items,recipes:k.recipes,asks:k.asks||[],ideas:k.ideas||null,extra:k.extra||[],tombstones:k.tombstones}; }
const kStable=function(v){ return Array.isArray(v)?'['+v.map(kStable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(function(x){ return JSON.stringify(x)+':'+kStable(v[x]); }).join(',')+'}':JSON.stringify(v); };
const kCanon=function(k){ const by=function(a,b){ return a.id<b.id?-1:1; }; return kStable([k.items.slice().sort(by),k.recipes.slice().sort(by),(k.asks||[]).slice().sort(by),k.ideas||null,(k.extra||[]).slice().sort(by)]); };
// → {merged, changedLocal, changedRemote}
function mergeKitchenDocs(localRaw,remoteRaw,now){
  const local=normKitchen(localRaw), remote=normKitchen(remoteRaw);
  const tombs={};
  local.tombstones.concat(remote.tombstones).forEach(function(x){ if(!tombs[x.id]||x.deletedAt>tombs[x.id])tombs[x.id]=x.deletedAt; });
  const pick=function(a,b){
    const by={};
    a.concat(b).forEach(function(it){ const p=by[it.id]; if(!p||(it.updatedAt||0)>(p.updatedAt||0))by[it.id]=it; });
    return Object.keys(by).map(function(id){ return by[id]; }).filter(function(it){ return !(tombs[it.id]&&tombs[it.id]>=(it.updatedAt||0)); });
  };
  const cutoff=(now||Date.now())-60*86400000;
  // a photo ask moves forward only (waiting → reading → done → applied), so a second reader can't undo an applied one
  const pickAsks=function(a,b){
    const rank=function(x){ return KITCHEN_ASK_STATES.indexOf(x.state); }, by={};
    a.concat(b).forEach(function(it){ const p=by[it.id]; if(!p||rank(it)>rank(p)||(rank(it)===rank(p)&&(it.updatedAt||0)>(p.updatedAt||0)))by[it.id]=it; });
    return Object.keys(by).map(function(id){ return by[id]; }).filter(function(it){ return !tombs[it.id]; }).sort(function(x,y){ return x.at-y.at; });
  };
  const merged={items:pick(local.items,remote.items),recipes:pick(local.recipes,remote.recipes),asks:pickAsks(local.asks,remote.asks),
    ideas:!remote.ideas||(local.ideas&&local.ideas.at>=remote.ideas.at)?local.ideas:remote.ideas, // the newer set of ideas
    extra:pick(local.extra,remote.extra),
    tombstones:Object.keys(tombs).filter(function(id){ return tombs[id]>cutoff; }).map(function(id){ return {id:id,deletedAt:tombs[id]}; })};
  return {merged:merged,changedLocal:kCanon(merged)!==kCanon(local),
    changedRemote:kCanon(merged)!==kCanon(remote)||merged.tombstones.length!==remote.tombstones.length};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={normKitchen:normKitchen,mergeKitchenDocs:mergeKitchenDocs,kPlaceOf:kPlaceOf,kNudge:kNudge,kMatch:kMatch,kScale:kScale,kSteps:kSteps,kPic:kPic};
}
