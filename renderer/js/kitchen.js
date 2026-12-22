/* The Kitchen tab: what food he has (the pantry), the recipes he makes (and which ones he likes), meals he
   could make from what's there, and a shopping list for the meals he plans to make plus anything he adds to it
   himself (typed, or read from a photo of a list or an empty package: kitchen-photo.js).
   "Made it" takes a recipe's ingredients out of the pantry; what runs out can go on his grocery list.
   What the Agent buys on a grocery order goes back into the pantry (grocery-list.js applyListUpdate).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   The top half has no DOM in it, so test/kitchen.test.js can load it in Node.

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

/* ── units ── */
const KITCHEN_UNITS={
  tsp:['tsp','tsps','teaspoon','teaspoons'], tbsp:['tbsp','tbsps','tbs','tablespoon','tablespoons'],
  cup:['cup','cups'], floz:['fl oz','fluid ounce','fluid ounces'], pt:['pt','pint','pints'], qt:['qt','quart','quarts'],
  gal:['gal','gallon','gallons'], ml:['ml','milliliter','milliliters','millilitre','millilitres'], l:['l','liter','liters','litre','litres'],
  oz:['oz','ounce','ounces'], lb:['lb','lbs','pound','pounds'], g:['g','gram','grams'], kg:['kg','kilogram','kilograms'],
  dozen:['dozen'], can:['can','cans'], clove:['clove','cloves'], pkg:['pkg','package','packages','pack','packs'],
  bag:['bag','bags'], box:['box','boxes'], jar:['jar','jars'], bottle:['bottle','bottles'], bunch:['bunch','bunches'],
  slice:['slice','slices'], stick:['stick','sticks'], head:['head','heads'], loaf:['loaf','loaves'], piece:['piece','pieces']
};
// how much of the family's base each unit is: volume in ml, weight in g, a count in ones
const KITCHEN_BASE={tsp:['v',4.929],tbsp:['v',14.787],cup:['v',236.59],floz:['v',29.574],pt:['v',473.18],qt:['v',946.35],gal:['v',3785.4],ml:['v',1],l:['v',1000],
  oz:['w',28.35],lb:['w',453.59],g:['w',1],kg:['w',1000],'':['n',1],dozen:['n',12]};
const KITCHEN_UNIT_OF=(function(){ const m={}; Object.keys(KITCHEN_UNITS).forEach(function(u){ KITCHEN_UNITS[u].forEach(function(a){ m[a]=u; }); }); return m; })();
function kUnit(s){ const k=String(s||'').toLowerCase().replace(/\.$/,'').trim(); return KITCHEN_UNIT_OF[k]||(k===''?'':null); }
// qty in `from` units as `to` units, or null when they can't be compared (a can against cups)
function kConvert(qty,from,to){
  from=from||''; to=to||'';
  if(from===to)return qty;
  const a=KITCHEN_BASE[from], b=KITCHEN_BASE[to];
  if(!a||!b||a[0]!==b[0])return null;
  return qty*a[1]/b[1];
}
const kRound=function(n){ return Math.round(n*100)/100; };
function kFmtQty(qty,unit){
  if(qty==null)return '';
  const whole=Math.floor(qty+1e-9), frac=kRound(qty-whole);
  const F={0.25:'1/4',0.33:'1/3',0.5:'1/2',0.67:'2/3',0.75:'3/4'};
  const n=F[frac]?(whole?whole+' ':'')+F[frac]:String(kRound(qty));
  return unit?n+' '+unit:n;
}

/* ── names ── "Large Eggs" and "egg" are the same food; "rice vinegar" isn't rice */
function kSingular(w){
  if(w.length>4&&/ies$/.test(w))return w.slice(0,-3)+'y';
  if(w.length>4&&/(ches|shes|xes|oes)$/.test(w))return w.slice(0,-2);
  if(w.length>3&&/s$/.test(w)&&!/(ss|us|is)$/.test(w))return w.slice(0,-1);
  return w;
}
function foodKey(s){
  return String(s||'').toLowerCase().replace(/\(.*?\)/g,' ').replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(Boolean).map(kSingular).join(' ');
}
function sameFood(a,b){
  const ka=foodKey(a), kb=foodKey(b);
  if(!ka||!kb)return false;
  if(ka===kb)return true;
  const wa=ka.split(' '), wb=kb.split(' ');
  const short=wa.length<=wb.length?wa:wb, long=short===wa?wb:wa;
  // the shorter name's words are all in the longer one, and they name the same thing (the last word)
  // "tomatoes on the vine", "tuna in water": the thing is named before on / in / with
  const head=function(w){ const i=w.findIndex(function(x,n){ return n>0&&(x==='on'||x==='in'||x==='with'); }); return (i===-1?w:w.slice(0,i)).slice(-1)[0]; };
  return head(short)===head(long)&&short.every(function(w){ return long.indexOf(w)!==-1; });
}
// always in the kitchen: never missing, never used up
const KITCHEN_STAPLES=['salt','pepper','black pepper','salt and pepper','water','ice'];
const isStaple=function(name){ const k=foodKey(name).replace(/^(?:a )?(?:pinch|dash) of /,'').replace(/ (?:to taste|as needed|for seasoning)$/,''); return KITCHEN_STAPLES.some(function(s){ return foodKey(s)===k; }); };

/* "2 cups rice", "1 1/2 lb ground beef", "3 eggs", "1 onion, diced", "salt" → {name, qty|null, unit} */
const K_FRAC={'½':0.5,'¼':0.25,'¾':0.75,'⅓':1/3,'⅔':2/3,'⅛':0.125};
function kNum(s){
  s=String(s).trim();
  let m=/^(\d+)\s*([½¼¾⅓⅔⅛])$/.exec(s); if(m)return +m[1]+K_FRAC[m[2]];
  if(K_FRAC[s]!=null)return K_FRAC[s];
  m=/^(\d+)\s+(\d+)\/(\d+)$/.exec(s); if(m)return +m[1]+(+m[2])/(+m[3]||1);
  m=/^(\d+)\/(\d+)$/.exec(s); if(m)return (+m[1])/(+m[2]||1);
  return isFinite(+s)?+s:null;
}
function parseIngredient(line){
  let s=String(line||'').replace(/^\s*(?:[-*•]|\d+[.)])\s+/,'').trim();
  if(!s)return null;
  let qty=null, unit='';
  const m=/^(\d+\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)(?:\s*-\s*\d+(?:\.\d+)?)?\s*/.exec(s); // "2-3 cloves": the first number
  if(m){
    qty=kNum(m[1]); s=s.slice(m[0].length);
    const two=/^([a-z]+\.?\s+[a-z]+\.?)\b\s*/i.exec(s), one=/^([a-z]+\.?)(?=\s|$)\s*/i.exec(s);
    if(two&&kUnit(two[1].replace(/\.\s*/,' '))){ unit=kUnit(two[1].replace(/\.\s*/,' ')); s=s.slice(two[0].length); }
    else if(one&&kUnit(one[1])&&s.slice(one[0].length).trim()){ unit=kUnit(one[1]); s=s.slice(one[0].length); }
    s=s.replace(/^of\s+/i,'');
  }
  const name=s.split(',')[0].replace(/\s+/g,' ').trim().slice(0,80);
  if(!name)return null;
  if(unit==='dozen'){ qty=qty*12; unit=''; }
  return {name:name,qty:qty!=null&&qty>0?kRound(qty):null,unit:unit};
}
/* what he types in the pantry's Add box: one food per comma, line or semicolon ("2 lb chicken, eggs, 1 bag rice",
   as its hint shows). A recipe line keeps "1 onion, diced" as one */
function kPantryLines(text){
  return String(text||'').split(/[\n;,]/).map(parseIngredient).filter(Boolean);
}
const fmtIngredient=function(i){ return (i.qty!=null?kFmtQty(i.qty,i.unit)+' ':'')+i.name; };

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

/* ── what he has ── */
const pantryFind=function(items,name){ return items.find(function(i){ return sameFood(i.name,name); })||null; };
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
  module.exports={kBackIn:kBackIn,parseIngredient:parseIngredient,kPantryLines:kPantryLines,kConvert:kConvert,sameFood:sameFood,foodKey:foodKey,normKitchen:normKitchen,
    mergeKitchenDocs:mergeKitchenDocs,ingredientStatus:ingredientStatus,kIdeasCanMake:kIdeasCanMake,kIdeaShown:kIdeaShown,kIdeaFollowed:kIdeaFollowed,kKeepTalked:kKeepTalked,suggestMeals:suggestMeals,cookRecipe:cookRecipe,
    shoppingList:shoppingList,planNeeds:planNeeds,addToShop:addToShop,dropFromShop:dropFromShop,shopRowGone:shopRowGone,stockPantry:stockPantry,pantryRanOut:pantryRanOut,kFmtQty:kFmtQty,usePantry:usePantry,pantryAskTodo:pantryAskTodo,pantryAnswers:pantryAnswers,askToServe:askToServe,pruneAsks:pruneAsks,
    uncookRecipe:uncookRecipe,kPlaceOf:kPlaceOf,kNudge:kNudge,kMatch:kMatch,kScale:kScale,kSized:kSized,kFixSized:kFixSized,kSteps:kSteps,saveAgentRecipe:saveAgentRecipe};
}

/* ══ the page ══ */
if(typeof document!=='undefined'){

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
      // OpenRouter and makes a key, like the Agent tab's "Connect free" (wiring.js quickConnectAi)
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
/* ── Ideas from your pantry: his AIs suggest meals from what he has (main/kitchen-ai.js, agent/meal-ideas.js).
   The last ideas are kept in state.kitchen.ideas, so they're there after a restart and on his other devices.
   The phone has no AI of its own: it leaves an ask in the synced kitchen row and a computer answers it
   (kitchen-photo.js kpServe). What each idea is missing is worked out here against the pantry.
   They're asked for on their own the first time he opens Meals, sized to his Food plan (health.js); the box above
   them is for a different aim this time, with suggestions dropping down as he types (kitchen-aim.js). */
// his Food plan while it runs ({kcal, protein, carbs, fat} per day, from the Health tab), or null
function kPlan(){
  const p=typeof healthPlan==='function'?healthPlan():null;
  if(!p)return null;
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
      aim:kitchenUI.aim, plan:kPlan()});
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
window.renderKitchen=renderKitchen;
window.kitchenSync=kitchenSync;
window.kitchenProfile=kitchenProfile;
window.kitchenFollowFailed=function(name,why){ kFollowState(String(name||'')).why=String(why||'').slice(0,300); };
// kitchen-photo.js kpCollect: the computer couldn't come up with the meal ideas this phone asked for
window.kitchenIdeasFailed=function(why){ kitchenUI.ideasWhy=String(why||'').slice(0,300); };
// called from other page scripts, which can't see into this block: kitchen-photo.js (a food photo's items are
// off "ran out" on the grocery list, and a photo of one food is its picture), pantry-pictures.js (save and show
// what it found, replace pictures that won't load), shared-settings.js (the Connect card put away on another device)
window.kitchenBackIn=kitchenBackIn;
window.kSetOwnPic=kSetOwnPic;
window.kSave=kSave;
window.kBrokenPics=kBrokenPics;
window.kDrawConnect=kDrawConnect;
}
