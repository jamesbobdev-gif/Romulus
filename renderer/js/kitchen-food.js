/* The Kitchen tab's units, food names and ingredient lines (kitchen.js draws the tab): turning one unit into
   another, telling when two names are the same food ("Large Eggs" and "egg"), and reading a line he typed
   ("2 lb chicken") into {name, qty, unit}.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   No DOM in it, so test/kitchen.test.js can load it in Node. */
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
  if(/^\d{1,3}(?:,\d{3})+$/.test(s))s=s.replace(/,/g,''); // "1,000"
  return isFinite(+s)?+s:null;
}
function parseIngredient(line){
  let s=String(line||'').replace(/^\s*(?:[-*•]|\d+[.)])\s+/,'').trim();
  if(!s)return null;
  let qty=null, unit='';
  const m=/^(\d+\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+\s+\d+\/\d+|\d+\/\d+|\d{1,3}(?:,\d{3})+(?!\d)|\d*\.\d+|\d+)(?:\s*-\s*\d+(?:\.\d+)?)?\s*/.exec(s); // "2-3 cloves": the first number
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

if(typeof module!=='undefined'&&module.exports){
  module.exports={parseIngredient:parseIngredient,kPantryLines:kPantryLines,kConvert:kConvert,sameFood:sameFood,foodKey:foodKey,kFmtQty:kFmtQty,KITCHEN_BASE:KITCHEN_BASE,kUnit:kUnit,kRound:kRound,isStaple:isStaple};
}
